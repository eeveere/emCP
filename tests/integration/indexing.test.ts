import { mkdir, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { createSemanticCodeService } from '../../src/app.js';
import { loadConfig, type RuntimeConfig } from '../../src/config/index.js';
import {
  IndexIdentityMismatchError,
  InvalidIndexIdentityError,
  type EmbeddingIdentity,
  type EmbeddingProvider,
} from '../../src/core/index.js';

const temporaryDirectories: string[] = [];

afterEach(async () =>
  Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  ),
);

class ControlledEmbeddingProvider implements EmbeddingProvider {
  public identifyCalls = 0;
  public embedCalls = 0;
  public readonly embeddedInputs: string[] = [];
  public readonly diagnosticInputs: (string | undefined)[] = [];
  public failEmbedding = false;

  public constructor(private readonly identity: EmbeddingIdentity) {}

  public identify(_signal?: AbortSignal, diagnosticInput?: string): Promise<EmbeddingIdentity> {
    this.identifyCalls += 1;
    this.diagnosticInputs.push(diagnosticInput);
    return Promise.resolve(this.identity);
  }

  public embed(inputs: string[]): Promise<number[][]> {
    this.embedCalls += 1;
    this.embeddedInputs.push(...inputs);
    if (this.failEmbedding) return Promise.reject(new Error('injected embedding failure'));
    return Promise.resolve(
      inputs.map((input) =>
        Array.from(
          { length: this.identity.dimensions },
          (_, index) => (input.length + index) / 100,
        ),
      ),
    );
  }
}

interface StoredChunkRow {
  id: string;
  path: string;
  sequence: number;
  vector: Uint8Array;
}

function chunksForGeneration(databasePath: string, generationId: number): StoredChunkRow[] {
  const database = new DatabaseSync(databasePath, { readOnly: true });
  try {
    return database
      .prepare(
        `SELECT id, path, sequence, vector
         FROM chunks
         WHERE generation_id = ?
         ORDER BY sequence`,
      )
      .all(generationId) as unknown as StoredChunkRow[];
  } finally {
    database.close();
  }
}

async function fixture(): Promise<{ config: RuntimeConfig; root: string }> {
  const root = await mkdtemp(path.join(process.cwd(), '.indexing-test-'));
  temporaryDirectories.push(root);
  await mkdir(path.join(root, 'src'), { recursive: true });
  await writeFile(
    path.join(root, 'src', 'feature.ts'),
    ['export function feature(): string {', "  return 'semantic behavior';", '}', ''].join('\n'),
  );
  return {
    root,
    config: await loadConfig({
      cwd: root,
      env: { SEMANTIC_MCP_ROOT: root, EMBEDDING_MODEL: 'model-a', EMBEDDING_BATCH_SIZE: '2' },
    }),
  };
}

function provider(model = 'model-a'): ControlledEmbeddingProvider {
  return new ControlledEmbeddingProvider({
    provider: 'fake',
    baseUrl: 'http://127.0.0.1/v1',
    model,
    dimensions: 3,
  });
}

describe('durable repository indexing', () => {
  it('builds an active generation and reads status without endpoint traffic', async () => {
    const { config } = await fixture();
    const embeddings = provider();
    const service = createSemanticCodeService(config, embeddings);
    const phases: string[] = [];
    const built = await service.buildIndex({
      onProgress: (progress) => {
        phases.push(progress.phase);
      },
    });
    expect(built).toMatchObject({
      ok: true,
      value: { generation: { state: 'active', fileCount: 1 } },
    });
    expect(embeddings.identifyCalls).toBe(1);
    expect(embeddings.embedCalls).toBeGreaterThan(0);
    expect(phases).toEqual(['extracting', 'identifying', 'embedding', 'committing']);

    const callsBeforeStatus = embeddings.identifyCalls + embeddings.embedCalls;
    const status = await service.indexStatus();
    expect(status).toMatchObject({
      ok: true,
      value: { state: 'ready', activeGeneration: { fileCount: 1 } },
    });
    expect(embeddings.identifyCalls + embeddings.embedCalls).toBe(callsBeforeStatus);

    const restarted = createSemanticCodeService(config, provider());
    const restartedStatus = await restarted.indexStatus();
    expect(restartedStatus.ok && restartedStatus.value.state).toBe('ready');
    expect(typeof (restartedStatus.ok && restartedStatus.value.activeGeneration?.chunkCount)).toBe(
      'number',
    );
  });

  it('keeps the active generation and skips embedding for an unchanged repository', async () => {
    const { config } = await fixture();
    const embeddings = provider();
    const service = createSemanticCodeService(config, embeddings);
    const first = await service.buildIndex();
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const embeddedAfterFirstBuild = embeddings.embeddedInputs.length;

    const second = await service.buildIndex();
    expect(second).toMatchObject({
      ok: true,
      value: {
        mode: 'incremental',
        generationChanged: false,
        generation: { id: first.value.generation.id },
        changes: {
          addedFileCount: 0,
          modifiedFileCount: 0,
          deletedFileCount: 0,
          unchangedFileCount: 1,
          embeddedChunkCount: 0,
          reusedChunkCount: first.value.generation.chunkCount,
        },
      },
    });
    expect(embeddings.identifyCalls).toBe(2);
    expect(embeddings.embeddedInputs).toHaveLength(embeddedAfterFirstBuild);
    const database = new DatabaseSync(config.databasePath, { readOnly: true });
    const generationCount = database.prepare('SELECT COUNT(*) AS count FROM generations').get();
    database.close();
    expect(generationCount?.count).toBe(1);

    const controller = new AbortController();
    const abortedNoop = await service.buildIndex({
      signal: controller.signal,
      onProgress: ({ phase }) => {
        if (phase === 'embedding') controller.abort();
      },
    });
    expect(abortedNoop.ok).toBe(false);
    await expect(service.indexStatus()).resolves.toMatchObject({
      ok: true,
      value: { activeGeneration: { id: first.value.generation.id } },
    });
  });

  it('reuses only exact chunks across additions, modifications, deletions, and renames', async () => {
    const { config, root } = await fixture();
    const sourceDirectory = path.join(root, 'src');
    await Promise.all([
      writeFile(path.join(sourceDirectory, 'unchanged.ts'), "export const unchanged = 'stable';\n"),
      writeFile(path.join(sourceDirectory, 'modified.ts'), "export const modified = 'before';\n"),
      writeFile(path.join(sourceDirectory, 'deleted.ts'), "export const deleted = 'gone';\n"),
      writeFile(path.join(sourceDirectory, 'rename-old.ts'), "export const renamed = 'same';\n"),
    ]);
    const embeddings = provider();
    const service = createSemanticCodeService(config, embeddings);
    const first = await service.buildIndex();
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const previousChunks = chunksForGeneration(config.databasePath, first.value.generation.id);
    const embeddedAfterFirstBuild = embeddings.embeddedInputs.length;

    await Promise.all([
      writeFile(path.join(sourceDirectory, 'modified.ts'), "export const modified = 'after';\n"),
      writeFile(path.join(sourceDirectory, 'added.ts'), "export const added = 'new';\n"),
      rm(path.join(sourceDirectory, 'deleted.ts')),
      rename(
        path.join(sourceDirectory, 'rename-old.ts'),
        path.join(sourceDirectory, 'rename-new.ts'),
      ),
    ]);

    const second = await service.buildIndex();
    expect(second).toMatchObject({
      ok: true,
      value: {
        mode: 'incremental',
        generationChanged: true,
        changes: {
          addedFileCount: 2,
          modifiedFileCount: 1,
          deletedFileCount: 2,
          unchangedFileCount: 2,
          embeddedChunkCount: 3,
          reusedChunkCount: 2,
        },
      },
    });
    if (!second.ok) return;
    expect(embeddings.embeddedInputs.length - embeddedAfterFirstBuild).toBe(3);

    const currentChunks = chunksForGeneration(config.databasePath, second.value.generation.id);
    expect(currentChunks.map(({ path: chunkPath }) => chunkPath)).toEqual([
      'src/added.ts',
      'src/feature.ts',
      'src/modified.ts',
      'src/rename-new.ts',
      'src/unchanged.ts',
    ]);
    expect(currentChunks.map(({ sequence }) => sequence)).toEqual([0, 1, 2, 3, 4]);
    expect(currentChunks.some(({ path: chunkPath }) => chunkPath === 'src/deleted.ts')).toBe(false);
    expect(currentChunks.some(({ path: chunkPath }) => chunkPath === 'src/rename-old.ts')).toBe(
      false,
    );

    for (const unchangedPath of ['src/feature.ts', 'src/unchanged.ts']) {
      const previous = previousChunks.find(({ path: chunkPath }) => chunkPath === unchangedPath);
      const current = currentChunks.find(({ path: chunkPath }) => chunkPath === unchangedPath);
      expect(previous).toBeDefined();
      expect(current).toBeDefined();
      expect(current?.id).toBe(previous?.id);
      expect(Buffer.from(current?.vector ?? [])).toEqual(Buffer.from(previous?.vector ?? []));
    }
  });

  it('reuses an unchanged prefix chunk inside a partially modified file', async () => {
    const { config, root } = await fixture();
    const chunkedConfig: RuntimeConfig = {
      ...config,
      repository: {
        ...config.repository,
        chunking: { targetTokens: 2, maximumTokens: 2, overlapTokens: 0 },
      },
    };
    const sourcePath = path.join(root, 'src', 'feature.ts');
    await writeFile(sourcePath, 'alpha\nbeta\ngamma\ndelta\n');
    const embeddings = provider();
    const service = createSemanticCodeService(chunkedConfig, embeddings);
    const first = await service.buildIndex();
    expect(first).toMatchObject({ ok: true, value: { generation: { chunkCount: 2 } } });
    if (!first.ok) return;
    const embeddedAfterFirstBuild = embeddings.embeddedInputs.length;

    await writeFile(sourcePath, 'alpha\nbeta\ngamma\nepsilon\n');
    const second = await service.buildIndex();
    expect(second).toMatchObject({
      ok: true,
      value: {
        mode: 'incremental',
        generationChanged: true,
        changes: {
          modifiedFileCount: 1,
          embeddedChunkCount: 1,
          reusedChunkCount: 1,
        },
      },
    });
    expect(embeddings.embeddedInputs.length - embeddedAfterFirstBuild).toBe(1);
  });

  it('force rebuilds every chunk even when the identity and sources are unchanged', async () => {
    const { config } = await fixture();
    const embeddings = provider();
    const service = createSemanticCodeService(config, embeddings);
    const first = await service.buildIndex();
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const embeddedAfterFirstBuild = embeddings.embeddedInputs.length;

    const rebuilt = await service.buildIndex({ force: true });
    expect(rebuilt).toMatchObject({
      ok: true,
      value: {
        mode: 'full',
        generationChanged: true,
        changes: {
          addedFileCount: 0,
          modifiedFileCount: 0,
          deletedFileCount: 0,
          unchangedFileCount: 1,
          embeddedChunkCount: first.value.generation.chunkCount,
          reusedChunkCount: 0,
        },
      },
    });
    if (!rebuilt.ok) return;
    expect(rebuilt.value.generation.id).not.toBe(first.value.generation.id);
    expect(embeddings.embeddedInputs.length - embeddedAfterFirstBuild).toBe(
      first.value.generation.chunkCount,
    );
  });

  it('replans chunks when chunking settings change instead of treating the repository as unchanged', async () => {
    const { config, root } = await fixture();
    await writeFile(path.join(root, 'src', 'feature.ts'), 'alpha\nbeta\ngamma\ndelta\n');
    const smallChunks: RuntimeConfig = {
      ...config,
      repository: {
        ...config.repository,
        chunking: { targetTokens: 1, maximumTokens: 1, overlapTokens: 0 },
      },
    };
    const largerChunks: RuntimeConfig = {
      ...config,
      repository: {
        ...config.repository,
        chunking: { targetTokens: 2, maximumTokens: 2, overlapTokens: 0 },
      },
    };
    const embeddings = provider();
    const first = await createSemanticCodeService(smallChunks, embeddings).buildIndex();
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const embeddedAfterFirstBuild = embeddings.embeddedInputs.length;

    const second = await createSemanticCodeService(largerChunks, embeddings).buildIndex();
    expect(second).toMatchObject({
      ok: true,
      value: {
        mode: 'incremental',
        generationChanged: true,
        changes: { modifiedFileCount: 1, unchangedFileCount: 0 },
      },
    });
    if (!second.ok || !second.value.changes) return;
    expect(second.value.changes.embeddedChunkCount).toBeGreaterThan(0);
    expect(second.value.changes.embeddedChunkCount + second.value.changes.reusedChunkCount).toBe(
      second.value.generation.chunkCount,
    );
    expect(embeddings.embeddedInputs.length - embeddedAfterFirstBuild).toBe(
      second.value.changes.embeddedChunkCount,
    );
    expect(second.value.generation.id).not.toBe(first.value.generation.id);
  });

  it('treats a path-filtered build as the complete replacement snapshot', async () => {
    const { config, root } = await fixture();
    await mkdir(path.join(root, 'docs'), { recursive: true });
    await writeFile(path.join(root, 'docs', 'guide.md'), '# Guide\n\nSemantic guide content.\n');
    const embeddings = provider();
    const service = createSemanticCodeService(config, embeddings);
    const first = await service.buildIndex();
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    const filtered = await service.buildIndex({ paths: ['src'] });
    expect(filtered).toMatchObject({
      ok: true,
      value: {
        mode: 'incremental',
        generationChanged: true,
        generation: { fileCount: 1 },
        changes: {
          addedFileCount: 0,
          modifiedFileCount: 0,
          deletedFileCount: 1,
          unchangedFileCount: 1,
          embeddedChunkCount: 0,
          reusedChunkCount: 1,
        },
      },
    });
    if (!filtered.ok) return;
    expect(chunksForGeneration(config.databasePath, filtered.value.generation.id)).toMatchObject([
      { path: 'src/feature.ts', sequence: 0 },
    ]);
    await expect(service.indexStatus()).resolves.toMatchObject({
      ok: true,
      value: { activeGeneration: { id: filtered.value.generation.id, fileCount: 1 } },
    });

    const embeddedBeforeForce = embeddings.embeddedInputs.length;
    const forcedFiltered = await service.buildIndex({ force: true, paths: ['src'] });
    expect(forcedFiltered).toMatchObject({
      ok: true,
      value: {
        mode: 'full',
        generationChanged: true,
        generation: { fileCount: 1 },
        changes: { embeddedChunkCount: 1, reusedChunkCount: 0 },
      },
    });
    expect(embeddings.embeddedInputs.length - embeddedBeforeForce).toBe(1);
  });

  it('handles an empty first build, an empty no-op, and deletion of the final file', async () => {
    const { config, root } = await fixture();
    const sourcePath = path.join(root, 'src', 'feature.ts');
    await rm(sourcePath);
    const embeddings = provider();
    const service = createSemanticCodeService(config, embeddings);

    const firstEmpty = await service.buildIndex();
    expect(firstEmpty).toMatchObject({
      ok: true,
      value: {
        mode: 'full',
        generationChanged: true,
        generation: { fileCount: 0, chunkCount: 0 },
      },
    });
    if (!firstEmpty.ok) return;
    const repeatedEmpty = await service.buildIndex();
    expect(repeatedEmpty).toMatchObject({
      ok: true,
      value: {
        mode: 'incremental',
        generationChanged: false,
        generation: { id: firstEmpty.value.generation.id },
      },
    });

    await writeFile(sourcePath, "export const finalFile = 'temporary';\n");
    const withFile = await service.buildIndex();
    expect(withFile).toMatchObject({
      ok: true,
      value: { changes: { addedFileCount: 1, embeddedChunkCount: 1 } },
    });
    if (!withFile.ok) return;
    const embeddedBeforeDeletion = embeddings.embeddedInputs.length;
    await rm(sourcePath);
    const deletedFinalFile = await service.buildIndex();
    expect(deletedFinalFile).toMatchObject({
      ok: true,
      value: {
        mode: 'incremental',
        generationChanged: true,
        generation: { fileCount: 0, chunkCount: 0 },
        changes: {
          deletedFileCount: 1,
          embeddedChunkCount: 0,
          reusedChunkCount: 0,
        },
      },
    });
    expect(embeddings.embeddedInputs).toHaveLength(embeddedBeforeDeletion);
  });

  it('requires force for an identity change and activates a distinct replacement generation', async () => {
    const { config } = await fixture();
    const firstService = createSemanticCodeService(config, provider('model-a'));
    const first = await firstService.buildIndex();
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    const changedService = createSemanticCodeService(config, provider('model-b'));
    const rejected = await changedService.buildIndex();
    expect(!rejected.ok && rejected.error).toBeInstanceOf(IndexIdentityMismatchError);
    const unchanged = await changedService.indexStatus();
    expect(unchanged.ok && unchanged.value.activeGeneration?.id).toBe(first.value.generation.id);

    const rebuilt = await changedService.buildIndex({ force: true });
    expect(rebuilt.ok).toBe(true);
    if (!rebuilt.ok) return;
    expect(rebuilt.value.generation.id).not.toBe(first.value.generation.id);
    expect(rebuilt.value.generation.identity.model).toBe('model-b');
  });

  it('persists purpose-aware profile identity and requires force when it changes', async () => {
    const { config } = await fixture();
    const nomicConfig: RuntimeConfig = {
      ...config,
      embedding: { ...config.embedding, profile: { id: 'nomic-v1.5' } },
    };
    const embeddings = provider();
    const nomic = createSemanticCodeService(nomicConfig, embeddings);
    const first = await nomic.buildIndex();
    expect(first).toMatchObject({
      ok: true,
      value: {
        generation: {
          identity: { embeddingProfile: { id: 'nomic-v1.5', version: '1' } },
        },
        embedding: { profile: { id: 'nomic-v1.5' } },
      },
    });
    expect(embeddings.diagnosticInputs).toEqual([
      'search_query: semantic-code-mcp dimension probe',
    ]);
    expect(embeddings.embeddedInputs.every((input) => input.startsWith('search_document: '))).toBe(
      true,
    );

    const generic = createSemanticCodeService(config, embeddings);
    const embeddedBeforeMismatch = embeddings.embeddedInputs.length;
    const rejected = await generic.buildIndex();
    expect(!rejected.ok && rejected.error).toBeInstanceOf(IndexIdentityMismatchError);
    expect(embeddings.embeddedInputs).toHaveLength(embeddedBeforeMismatch);

    const rebuilt = await generic.buildIndex({ force: true });
    expect(rebuilt).toMatchObject({
      ok: true,
      value: {
        mode: 'full',
        generation: { identity: { embeddingProfile: { id: 'generic', version: '1' } } },
      },
    });
    expect(embeddings.embeddedInputs.at(-1)).not.toMatch(/^search_document:/);
  });

  it('retains the active generation when a replacement embedding batch fails', async () => {
    const { config, root } = await fixture();
    const firstService = createSemanticCodeService(config, provider());
    const first = await firstService.buildIndex();
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    await writeFile(
      path.join(root, 'src', 'feature.ts'),
      "export function feature(): string { return 'changed behavior'; }\n",
    );

    const failingProvider = provider();
    failingProvider.failEmbedding = true;
    const failingService = createSemanticCodeService(config, failingProvider);
    const failed = await failingService.buildIndex();
    expect(failed.ok).toBe(false);
    const status = await failingService.indexStatus();
    expect(status).toMatchObject({
      ok: true,
      value: {
        state: 'ready',
        activeGeneration: { id: first.value.generation.id, state: 'active' },
        latestGeneration: { state: 'failed', chunkCount: 0, fileCount: 0 },
      },
    });
    if (!status.ok || !status.value.latestGeneration) return;
    const database = new DatabaseSync(config.databasePath, { readOnly: true });
    const failedChunks = database
      .prepare('SELECT COUNT(*) AS count FROM chunks WHERE generation_id = ?')
      .get(status.value.latestGeneration.id);
    const failedFts = database
      .prepare('SELECT COUNT(*) AS count FROM chunk_fts WHERE generation_id = ?')
      .get(status.value.latestGeneration.id);
    database.close();
    expect(failedChunks?.count).toBe(0);
    expect(failedFts?.count).toBe(0);
  });

  it('removes copied chunks when an incremental replacement is cancelled', async () => {
    const { config, root } = await fixture();
    await writeFile(path.join(root, 'src', 'stable.ts'), "export const stable = 'unchanged';\n");
    const embeddings = provider();
    const service = createSemanticCodeService(config, embeddings);
    const first = await service.buildIndex();
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    await writeFile(
      path.join(root, 'src', 'feature.ts'),
      "export const feature = 'changed after the first generation';\n",
    );
    const controller = new AbortController();

    const cancelled = await service.buildIndex({
      signal: controller.signal,
      onProgress: ({ phase }) => {
        if (phase === 'embedding') controller.abort();
      },
    });
    expect(cancelled.ok).toBe(false);
    const status = await service.indexStatus();
    expect(status).toMatchObject({
      ok: true,
      value: {
        state: 'ready',
        activeGeneration: { id: first.value.generation.id },
        latestGeneration: { state: 'failed', fileCount: 0, chunkCount: 0 },
      },
    });
    if (!status.ok || !status.value.latestGeneration) return;
    const database = new DatabaseSync(config.databasePath, { readOnly: true });
    const failedRows = database
      .prepare(
        `SELECT
           (SELECT COUNT(*) FROM chunks WHERE generation_id = ?) AS chunks,
           (SELECT COUNT(*) FROM chunk_fts WHERE generation_id = ?) AS fts`,
      )
      .get(status.value.latestGeneration.id, status.value.latestGeneration.id);
    database.close();
    expect(failedRows).toEqual({ chunks: 0, fts: 0 });
  });

  it('returns cancellation before creating the database', async () => {
    const { config } = await fixture();
    const controller = new AbortController();
    controller.abort();
    const service = createSemanticCodeService(config, provider());
    const result = await service.buildIndex({ signal: controller.signal });
    expect(result.ok).toBe(false);
    await expect(service.indexStatus()).resolves.toEqual({
      ok: true,
      value: { databasePath: config.databasePath, state: 'not-created' },
    });
  });

  it('does not activate a generation cancelled after embedding', async () => {
    const { config } = await fixture();
    const controller = new AbortController();
    const embeddings = provider();
    const embed = embeddings.embed.bind(embeddings);
    embeddings.embed = async (inputs) => {
      const vectors = await embed(inputs);
      controller.abort();
      return vectors;
    };
    const service = createSemanticCodeService(config, embeddings);
    const result = await service.buildIndex({ signal: controller.signal });
    expect(result.ok).toBe(false);
    await expect(service.indexStatus()).resolves.toMatchObject({
      ok: true,
      value: {
        state: 'failed',
        latestGeneration: { state: 'failed', fileCount: 0, chunkCount: 0 },
      },
    });
  });

  it('rejects an unsafe provider identity before creating the database', async () => {
    const { config } = await fixture();
    const unsafe = new ControlledEmbeddingProvider({
      provider: 'fake',
      baseUrl: 'https://user:secret@example.test/v1',
      model: 'model-a',
      dimensions: 3,
    });
    const service = createSemanticCodeService(config, unsafe);
    const result = await service.buildIndex();
    expect(!result.ok && result.error).toBeInstanceOf(InvalidIndexIdentityError);
    await expect(service.indexStatus()).resolves.toEqual({
      ok: true,
      value: { databasePath: config.databasePath, state: 'not-created' },
    });
  });
});
