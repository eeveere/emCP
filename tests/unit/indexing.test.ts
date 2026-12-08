import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import {
  decodeFloat32Vector,
  decodeFloat32VectorView,
  encodeFloat32Vector,
  IndexBusyError,
  IndexGenerationChangedError,
  InvalidVectorError,
  readIndexStatus,
  SQLiteIndexStore,
  UnrecognizedIndexDatabaseError,
  UnsupportedIndexSchemaError,
  type ExtractionReport,
  type IndexIdentity,
} from '../../src/core/index.js';

const temporaryDirectories: string[] = [];

afterEach(async () =>
  Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  ),
);

async function temporaryDatabase(): Promise<string> {
  const directory = await mkdtemp(path.join(process.cwd(), '.index-store-test-'));
  temporaryDirectories.push(directory);
  return path.join(directory, '.semantic-index', 'index.db');
}

const identity: IndexIdentity = {
  repositoryRoot: '/repository',
  provider: 'fake',
  baseUrl: 'http://127.0.0.1/v1',
  model: 'test-model',
  dimensions: 2,
  chunkerVersion: 'line-aware-v1',
  embeddingTextVersion: 'chunk-context-v1',
  vectorFormat: 'float32-le-v1',
};

const chunk = {
  id: 'src/example.ts:1-1:stable',
  ordinal: 0,
  path: 'src/example.ts',
  language: 'typescript',
  startLine: 1,
  endLine: 1,
  tokenCount: 3,
  content: 'semantic example value',
  embeddingText: 'path: src/example.ts\nlanguage: typescript\nlines: 1-1\n\nsemantic example value',
};

const report: ExtractionReport = {
  repositoryRoot: identity.repositoryRoot,
  scannedFileCount: 1,
  extractedFileCount: 1,
  chunkCount: 1,
  chunkerVersion: 'line-aware-v1',
  files: [
    {
      path: chunk.path,
      language: chunk.language,
      size: chunk.content.length,
      contentHash: 'a'.repeat(64),
      chunks: [chunk],
    },
  ],
  chunks: [chunk],
  skippedFiles: [],
  warnings: [],
};

function activateSingleChunkGeneration(
  store: SQLiteIndexStore,
  buildIdentity: IndexIdentity = identity,
  createdAt = '2026-08-14T12:00:00.000Z',
): number {
  const begun = store.beginGeneration(buildIdentity, report, createdAt);
  if (!begun.ok) throw begun.error;
  const written = store.writeChunks(begun.value, [{ sequence: 0, chunk, vector: [0.25, 0.5] }]);
  if (!written.ok) throw written.error;
  const activated = store.activateGeneration(begun.value, '2026-08-14T12:01:00.000Z');
  if (!activated.ok) throw activated.error;
  return begun.value;
}

describe('portable vector blobs', () => {
  it('encodes and decodes deterministic little-endian Float32 values', () => {
    const encoded = encodeFloat32Vector([1, -2], 2);
    expect(encoded).toEqual({ ok: true, value: new Uint8Array([0, 0, 128, 63, 0, 0, 0, 192]) });
    if (!encoded.ok) return;
    const decoded = decodeFloat32Vector(encoded.value, 2);
    expect(decoded).toEqual({ ok: true, value: [1, -2] });
  });

  it('decodes stored blobs to Float32Array views with the same values', () => {
    const encoded = encodeFloat32Vector([1, -2, 0.5], 3);
    if (!encoded.ok) throw encoded.error;
    const decoded = decodeFloat32VectorView(encoded.value, 3);
    if (!decoded.ok) throw decoded.error;
    expect(decoded.value).toBeInstanceOf(Float32Array);
    expect([...decoded.value]).toEqual([1, -2, 0.5]);
    expect(decodeFloat32VectorView(encoded.value, 2).ok).toBe(false);
    expect(decodeFloat32VectorView(new Uint8Array(5)).ok).toBe(false);
  });

  it('copies a blob that shares or misaligns its buffer instead of aliasing it', () => {
    const encoded = encodeFloat32Vector([3, 4], 2);
    if (!encoded.ok) throw encoded.error;
    const shared = new Uint8Array(1 + encoded.value.byteLength + 4);
    shared.set(encoded.value, 1);
    const blob = shared.subarray(1, 1 + encoded.value.byteLength);
    const decoded = decodeFloat32VectorView(blob, 2);
    if (!decoded.ok) throw decoded.error;
    expect([...decoded.value]).toEqual([3, 4]);
    expect(decoded.value.buffer).not.toBe(shared.buffer);
    shared.fill(0);
    expect([...decoded.value]).toEqual([3, 4]);
  });

  it('rejects malformed dimensions and non-finite values', () => {
    const dimensions = encodeFloat32Vector([1], 2);
    expect(!dimensions.ok && dimensions.error).toBeInstanceOf(InvalidVectorError);
    const nonFinite = encodeFloat32Vector([Number.NaN]);
    expect(!nonFinite.ok && nonFinite.error).toBeInstanceOf(InvalidVectorError);
    const overflow = encodeFloat32Vector([Number.MAX_VALUE]);
    expect(!overflow.ok && overflow.error).toBeInstanceOf(InvalidVectorError);
  });
});

describe('SQLite index generations', () => {
  it('persists an activated generation, vectors, and synchronized FTS5 rows across restart', async () => {
    const databasePath = await temporaryDatabase();
    const opened = SQLiteIndexStore.open(databasePath);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    const store = opened.value;
    const begun = store.beginGeneration(identity, report, '2026-08-14T12:00:00.000Z');
    expect(begun.ok).toBe(true);
    if (!begun.ok) return;
    expect(store.writeChunks(begun.value, [{ sequence: 0, chunk, vector: [0.25, 0.5] }]).ok).toBe(
      true,
    );
    const activated = store.activateGeneration(begun.value, '2026-08-14T12:01:00.000Z');
    expect(activated).toMatchObject({
      ok: true,
      value: { state: 'active', fileCount: 1, chunkCount: 1 },
    });
    store.close();

    const restarted = readIndexStatus(databasePath);
    expect(restarted).toMatchObject({
      ok: true,
      value: {
        schemaVersion: 2,
        state: 'ready',
        activeGeneration: { fileCount: 1, chunkCount: 1 },
      },
    });

    const database = new DatabaseSync(databasePath, { readOnly: true, allowExtension: false });
    const fts = database
      .prepare("SELECT COUNT(*) AS count FROM chunk_fts WHERE chunk_fts MATCH 'semantic'")
      .get();
    const storedVector = database.prepare('SELECT vector FROM chunks').get()?.vector;
    database.close();
    expect(fts?.count).toBe(1);
    expect(storedVector).toEqual(new Uint8Array([0, 0, 128, 62, 0, 0, 0, 63]));
  });

  it('reads generation snapshots and copies exact chunks with a new sequence and synchronized FTS', async () => {
    const databasePath = await temporaryDatabase();
    const opened = SQLiteIndexStore.open(databasePath);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    const store = opened.value;
    const sourceGenerationId = activateSingleChunkGeneration(store);

    expect(store.readGenerationSnapshot(sourceGenerationId)).toEqual({
      ok: true,
      value: {
        generationId: sourceGenerationId,
        files: [
          {
            path: chunk.path,
            language: chunk.language,
            size: chunk.content.length,
            contentHash: 'a'.repeat(64),
          },
        ],
        chunks: [{ sequence: 0, chunk }],
      },
    });

    const target = store.beginGeneration(
      identity,
      report,
      '2026-08-14T12:02:00.000Z',
      sourceGenerationId,
    );
    expect(target.ok).toBe(true);
    if (!target.ok) return;
    expect(
      store.copyChunks(sourceGenerationId, target.value, [
        { sourceChunkId: chunk.id, sequence: 7, chunk },
      ]),
    ).toEqual({ ok: true, value: undefined });
    expect(store.readGenerationSnapshot(target.value)).toMatchObject({
      ok: true,
      value: {
        generationId: target.value,
        chunks: [{ sequence: 7, chunk }],
      },
    });
    expect(store.activateGeneration(target.value, '2026-08-14T12:03:00.000Z').ok).toBe(true);
    store.close();

    const database = new DatabaseSync(databasePath, { readOnly: true, allowExtension: false });
    const copied = database
      .prepare('SELECT sequence, vector FROM chunks WHERE generation_id = ?')
      .get(target.value);
    const fts = database
      .prepare(
        "SELECT COUNT(*) AS count FROM chunk_fts WHERE chunk_fts MATCH 'semantic' AND generation_id = ?",
      )
      .get(target.value);
    database.close();
    expect(copied).toEqual({
      sequence: 7,
      vector: new Uint8Array([0, 0, 128, 62, 0, 0, 0, 63]),
    });
    expect(fts?.count).toBe(1);
  });

  it('rejects vector reuse across a different identity or changed chunk metadata', async () => {
    const databasePath = await temporaryDatabase();
    const opened = SQLiteIndexStore.open(databasePath);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    const store = opened.value;
    const sourceGenerationId = activateSingleChunkGeneration(store);

    const differentIdentity: IndexIdentity = { ...identity, model: 'different-model' };
    const incompatibleTarget = store.beginGeneration(
      differentIdentity,
      report,
      '2026-08-14T12:02:00.000Z',
      sourceGenerationId,
    );
    expect(incompatibleTarget.ok).toBe(true);
    if (!incompatibleTarget.ok) return;
    const incompatibleCopy = store.copyChunks(sourceGenerationId, incompatibleTarget.value, [
      { sourceChunkId: chunk.id, sequence: 0, chunk },
    ]);
    expect(incompatibleCopy.ok).toBe(false);
    expect(
      store.failGeneration(
        incompatibleTarget.value,
        new Error('test cleanup'),
        '2026-08-14T12:03:00.000Z',
      ).ok,
    ).toBe(true);

    const exactIdentityTarget = store.beginGeneration(
      identity,
      report,
      '2026-08-14T12:04:00.000Z',
      sourceGenerationId,
    );
    expect(exactIdentityTarget.ok).toBe(true);
    if (!exactIdentityTarget.ok) return;
    const changedChunk = { ...chunk, content: `${chunk.content} changed` };
    const changedCopy = store.copyChunks(sourceGenerationId, exactIdentityTarget.value, [
      { sourceChunkId: chunk.id, sequence: 0, chunk: changedChunk },
    ]);
    expect(changedCopy.ok).toBe(false);

    const database = new DatabaseSync(databasePath, { readOnly: true, allowExtension: false });
    const targetChunkCount = database
      .prepare('SELECT COUNT(*) AS count FROM chunks WHERE generation_id = ?')
      .get(exactIdentityTarget.value)?.count;
    database.close();
    expect(targetChunkCount).toBe(0);
    expect(
      store.failGeneration(
        exactIdentityTarget.value,
        new Error('test cleanup'),
        '2026-08-14T12:05:00.000Z',
      ).ok,
    ).toBe(true);
    store.close();
  });

  it('rejects a stale expected active generation without creating a build', async () => {
    const databasePath = await temporaryDatabase();
    const opened = SQLiteIndexStore.open(databasePath);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    const store = opened.value;
    const originalGenerationId = activateSingleChunkGeneration(store);
    expect(store.confirmActiveGeneration(originalGenerationId)).toMatchObject({
      ok: true,
      value: { id: originalGenerationId, state: 'active' },
    });
    const replacement = store.beginGeneration(
      identity,
      report,
      '2026-08-14T12:02:00.000Z',
      originalGenerationId,
    );
    expect(replacement.ok).toBe(true);
    if (!replacement.ok) return;
    const busyConfirmation = store.confirmActiveGeneration(originalGenerationId);
    expect(!busyConfirmation.ok && busyConfirmation.error).toBeInstanceOf(IndexBusyError);
    expect(
      store.writeChunks(replacement.value, [{ sequence: 0, chunk, vector: [0.25, 0.5] }]).ok,
    ).toBe(true);
    expect(store.activateGeneration(replacement.value, '2026-08-14T12:03:00.000Z').ok).toBe(true);
    const changedConfirmation = store.confirmActiveGeneration(originalGenerationId);
    expect(!changedConfirmation.ok && changedConfirmation.error).toBeInstanceOf(
      IndexGenerationChangedError,
    );
    expect(store.confirmActiveGeneration(replacement.value)).toMatchObject({
      ok: true,
      value: { id: replacement.value, state: 'active' },
    });

    const stale = store.beginGeneration(
      identity,
      report,
      '2026-08-14T12:04:00.000Z',
      originalGenerationId,
    );
    expect(!stale.ok && stale.error).toBeInstanceOf(IndexGenerationChangedError);
    expect(store.status()).toMatchObject({
      ok: true,
      value: {
        state: 'ready',
        activeGeneration: { id: replacement.value },
        latestGeneration: { id: replacement.value },
      },
    });
    store.close();

    const database = new DatabaseSync(databasePath, { readOnly: true, allowExtension: false });
    const generationCount = database.prepare('SELECT COUNT(*) AS count FROM generations').get();
    database.close();
    expect(generationCount?.count).toBe(2);
  });

  it('refuses to fail an active generation and preserves its files, chunks, and FTS rows', async () => {
    const databasePath = await temporaryDatabase();
    const opened = SQLiteIndexStore.open(databasePath);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    const store = opened.value;
    const generationId = activateSingleChunkGeneration(store);

    expect(
      store.failGeneration(
        generationId,
        new Error('must not affect active data'),
        '2026-08-14T12:02:00.000Z',
      ).ok,
    ).toBe(false);
    expect(store.status()).toMatchObject({
      ok: true,
      value: {
        state: 'ready',
        activeGeneration: { id: generationId, fileCount: 1, chunkCount: 1 },
      },
    });
    expect(store.readGenerationSnapshot(generationId)).toMatchObject({
      ok: true,
      value: { files: [{ path: chunk.path }], chunks: [{ chunk: { id: chunk.id } }] },
    });
    store.close();

    const database = new DatabaseSync(databasePath, { readOnly: true, allowExtension: false });
    const rowCounts = database
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM files WHERE generation_id = ?) AS files,
           (SELECT COUNT(*) FROM chunks WHERE generation_id = ?) AS chunks,
           (SELECT COUNT(*) FROM chunk_fts WHERE generation_id = ?) AS fts`,
      )
      .get(generationId, generationId, generationId);
    database.close();
    expect(rowCounts).toEqual({ files: 1, chunks: 1, fts: 1 });
  });

  it('does not create a database while reporting not-created status', async () => {
    const databasePath = await temporaryDatabase();
    const status = readIndexStatus(databasePath);
    expect(status).toEqual({ ok: true, value: { databasePath, state: 'not-created' } });
    expect(existsSync(databasePath)).toBe(false);
  });

  it('rejects a concurrent generation owned by a live process', async () => {
    const databasePath = await temporaryDatabase();
    const first = SQLiteIndexStore.open(databasePath);
    const second = SQLiteIndexStore.open(databasePath);
    expect(first.ok && second.ok).toBe(true);
    if (!first.ok || !second.ok) return;
    const begun = first.value.beginGeneration(identity, report, '2026-08-14T12:00:00.000Z');
    expect(begun.ok).toBe(true);
    const blocked = second.value.beginGeneration(identity, report, '2026-08-14T12:00:01.000Z');
    expect(!blocked.ok && blocked.error).toBeInstanceOf(IndexBusyError);
    if (begun.ok) {
      expect(
        first.value.failGeneration(
          begun.value,
          new Error('test cleanup'),
          '2026-08-14T12:00:02.000Z',
        ).ok,
      ).toBe(true);
    }
    first.value.close();
    second.value.close();
  });

  it('recovers a building generation whose owner process no longer exists', async () => {
    const databasePath = await temporaryDatabase();
    const crashed = SQLiteIndexStore.open(databasePath, 2_147_483_647);
    expect(crashed.ok).toBe(true);
    if (!crashed.ok) return;
    const abandoned = crashed.value.beginGeneration(identity, report, '2026-08-14T12:00:00.000Z');
    expect(abandoned.ok).toBe(true);
    if (abandoned.ok) {
      expect(
        crashed.value.writeChunks(abandoned.value, [{ sequence: 0, chunk, vector: [0.25, 0.5] }])
          .ok,
      ).toBe(true);
    }
    crashed.value.close();

    const restarted = SQLiteIndexStore.open(databasePath);
    expect(restarted.ok).toBe(true);
    if (!restarted.ok) return;
    const replacement = restarted.value.beginGeneration(
      identity,
      report,
      '2026-08-14T12:01:00.000Z',
    );
    expect(replacement.ok).toBe(true);
    if (replacement.ok) {
      expect(
        restarted.value.failGeneration(
          replacement.value,
          new Error('test cleanup'),
          '2026-08-14T12:02:00.000Z',
        ).ok,
      ).toBe(true);
    }
    restarted.value.close();

    const database = new DatabaseSync(databasePath, { readOnly: true });
    const states = database
      .prepare('SELECT state, failure_code AS failureCode FROM generations ORDER BY id')
      .all();
    const ftsCount = database.prepare('SELECT COUNT(*) AS count FROM chunk_fts').get()?.count;
    database.close();
    expect(states).toEqual([
      { state: 'failed', failureCode: 'index.interrupted' },
      { state: 'failed', failureCode: null },
    ]);
    expect(ftsCount).toBe(0);
  });

  it('rejects database schemas newer than this release', async () => {
    const databasePath = await temporaryDatabase();
    await mkdir(path.dirname(databasePath), { recursive: true });
    const database = new DatabaseSync(databasePath);
    database.exec('PRAGMA user_version = 999');
    database.close();
    const status = readIndexStatus(databasePath);
    expect(!status.ok && status.error).toBeInstanceOf(UnsupportedIndexSchemaError);
  });

  it('migrates a copied version 1 database to generic profile identity without changing vectors', async () => {
    const databasePath = await temporaryDatabase();
    const opened = SQLiteIndexStore.open(databasePath);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    activateSingleChunkGeneration(opened.value);
    opened.value.close();

    const legacy = new DatabaseSync(databasePath);
    const vectorBefore = legacy.prepare('SELECT vector FROM chunks').get()?.vector;
    legacy.exec(`
      ALTER TABLE generations DROP COLUMN embedding_profile_fingerprint;
      ALTER TABLE generations DROP COLUMN embedding_profile_version;
      ALTER TABLE generations DROP COLUMN embedding_profile_id;
      PRAGMA user_version = 1;
    `);
    legacy.close();

    expect(readIndexStatus(databasePath)).toMatchObject({
      ok: true,
      value: {
        schemaVersion: 1,
        activeGeneration: {
          identity: { embeddingProfile: { id: 'generic', version: '1' } },
        },
      },
    });

    const migrated = SQLiteIndexStore.open(databasePath);
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(migrated.value.status()).toMatchObject({
      ok: true,
      value: {
        schemaVersion: 2,
        activeGeneration: {
          identity: { embeddingProfile: { id: 'generic', version: '1' } },
        },
      },
    });
    migrated.value.close();

    const verified = new DatabaseSync(databasePath, { readOnly: true });
    expect(verified.prepare('PRAGMA user_version').get()?.user_version).toBe(2);
    expect(verified.prepare('SELECT vector FROM chunks').get()?.vector).toEqual(vectorBefore);
    verified.close();
  });

  it('does not alter a malformed database that claims the version 1 schema', async () => {
    const databasePath = await temporaryDatabase();
    await mkdir(path.dirname(databasePath), { recursive: true });
    const malformed = new DatabaseSync(databasePath);
    malformed.exec('CREATE TABLE generations (id INTEGER PRIMARY KEY); PRAGMA user_version = 1');
    malformed.close();

    const opened = SQLiteIndexStore.open(databasePath);
    expect(!opened.ok && opened.error).toBeInstanceOf(UnrecognizedIndexDatabaseError);
    const verified = new DatabaseSync(databasePath, { readOnly: true });
    expect(verified.prepare('PRAGMA user_version').get()?.user_version).toBe(1);
    expect(
      verified.prepare("SELECT COUNT(*) AS count FROM pragma_table_info('generations')").get()
        ?.count,
    ).toBe(1);
    verified.close();
  });

  it('refuses to modify an unrelated or corrupt configured database', async () => {
    const unrelatedPath = await temporaryDatabase();
    await mkdir(path.dirname(unrelatedPath), { recursive: true });
    const unrelated = new DatabaseSync(unrelatedPath);
    unrelated.exec('CREATE TABLE user_data (value TEXT)');
    unrelated.close();
    const opened = SQLiteIndexStore.open(unrelatedPath);
    expect(!opened.ok && opened.error).toBeInstanceOf(UnrecognizedIndexDatabaseError);
    const check = new DatabaseSync(unrelatedPath, { readOnly: true });
    expect(
      check.prepare("SELECT name FROM sqlite_schema WHERE name = 'user_data'").get(),
    ).toBeDefined();
    check.close();

    const corruptPath = await temporaryDatabase();
    await mkdir(path.dirname(corruptPath), { recursive: true });
    await writeFile(corruptPath, 'not a sqlite database');
    const corrupt = readIndexStatus(corruptPath);
    expect(corrupt.ok).toBe(false);
  });
});
