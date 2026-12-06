import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { GENERIC_EMBEDDING_PROFILE_IDENTITY, validateEmbeddingProfileIdentity, } from '../embedding/index.js';
import { err, ok, sanitizeError } from '../result/index.js';
import { IndexBusyError, IndexGenerationChangedError, IndexStorageError, UnrecognizedIndexDatabaseError, UnsupportedIndexSchemaError, } from './errors.js';
import { INDEX_SCHEMA_VERSION, } from './types.js';
import { encodeFloat32Vector } from './vector.js';
const SCHEMA_VERSION_1 = `
CREATE TABLE IF NOT EXISTS generations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  state TEXT NOT NULL CHECK (state IN ('active', 'building', 'failed', 'superseded')),
  repository_root TEXT NOT NULL,
  provider TEXT NOT NULL,
  base_url TEXT NOT NULL,
  model TEXT NOT NULL,
  dimensions INTEGER NOT NULL CHECK (dimensions > 0),
  chunker_version TEXT NOT NULL,
  embedding_text_version TEXT NOT NULL,
  vector_format TEXT NOT NULL,
  created_at TEXT NOT NULL,
  completed_at TEXT,
  owner_pid INTEGER,
  file_count INTEGER NOT NULL DEFAULT 0 CHECK (file_count >= 0),
  chunk_count INTEGER NOT NULL DEFAULT 0 CHECK (chunk_count >= 0),
  failure_code TEXT,
  failure_message TEXT
) STRICT;

CREATE UNIQUE INDEX IF NOT EXISTS generations_one_active
  ON generations(state) WHERE state = 'active';
CREATE UNIQUE INDEX IF NOT EXISTS generations_one_building
  ON generations(state) WHERE state = 'building';

CREATE TABLE IF NOT EXISTS files (
  generation_id INTEGER NOT NULL REFERENCES generations(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  language TEXT NOT NULL,
  size INTEGER NOT NULL CHECK (size >= 0),
  content_hash TEXT NOT NULL,
  PRIMARY KEY (generation_id, path)
) STRICT, WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS chunks (
  generation_id INTEGER NOT NULL,
  id TEXT NOT NULL,
  sequence INTEGER NOT NULL CHECK (sequence >= 0),
  ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
  path TEXT NOT NULL,
  language TEXT NOT NULL,
  start_line INTEGER NOT NULL CHECK (start_line > 0),
  end_line INTEGER NOT NULL CHECK (end_line >= start_line),
  token_count INTEGER NOT NULL CHECK (token_count > 0),
  content TEXT NOT NULL,
  embedding_text TEXT NOT NULL,
  vector BLOB NOT NULL,
  PRIMARY KEY (generation_id, id),
  UNIQUE (generation_id, sequence),
  UNIQUE (generation_id, path, ordinal),
  FOREIGN KEY (generation_id, path) REFERENCES files(generation_id, path) ON DELETE CASCADE
) STRICT;

CREATE VIRTUAL TABLE IF NOT EXISTS chunk_fts USING fts5(
  content,
  path UNINDEXED,
  language UNINDEXED,
  chunk_id UNINDEXED,
  generation_id UNINDEXED,
  tokenize = 'unicode61'
);

CREATE TRIGGER IF NOT EXISTS chunks_after_insert AFTER INSERT ON chunks BEGIN
  INSERT INTO chunk_fts(rowid, content, path, language, chunk_id, generation_id)
  VALUES (NEW.rowid, NEW.content, NEW.path, NEW.language, NEW.id, NEW.generation_id);
END;

CREATE TRIGGER IF NOT EXISTS chunks_after_delete AFTER DELETE ON chunks BEGIN
  DELETE FROM chunk_fts WHERE rowid = OLD.rowid;
END;
`;
const SCHEMA_VERSION_2 = `
ALTER TABLE generations ADD COLUMN embedding_profile_id TEXT NOT NULL DEFAULT '${GENERIC_EMBEDDING_PROFILE_IDENTITY.id}';
ALTER TABLE generations ADD COLUMN embedding_profile_version TEXT NOT NULL DEFAULT '${GENERIC_EMBEDDING_PROFILE_IDENTITY.version}';
ALTER TABLE generations ADD COLUMN embedding_profile_fingerprint TEXT NOT NULL DEFAULT '${GENERIC_EMBEDDING_PROFILE_IDENTITY.fingerprint}';
`;
function requiredString(row, key) {
    const value = row[key];
    if (typeof value !== 'string')
        throw new Error(`Index row field ${key} is not text`);
    return value;
}
function optionalString(row, key) {
    const value = row[key];
    if (value === null || value === undefined)
        return undefined;
    if (typeof value !== 'string')
        throw new Error(`Index row field ${key} is not text`);
    return value;
}
function requiredNumber(row, key) {
    const value = row[key];
    if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
        throw new Error(`Index row field ${key} is not a safe integer`);
    }
    return value;
}
function generationState(value) {
    if (value === 'active' || value === 'building' || value === 'failed' || value === 'superseded') {
        return value;
    }
    throw new Error(`Unknown index generation state: ${value}`);
}
function generationFromRow(row) {
    const failureCode = optionalString(row, 'failureCode');
    const failureMessage = optionalString(row, 'failureMessage');
    const vectorFormat = requiredString(row, 'vectorFormat');
    if (vectorFormat !== 'float32-le-v1') {
        throw new Error(`Unsupported vector format: ${vectorFormat}`);
    }
    const embeddingProfile = validateEmbeddingProfileIdentity({
        id: requiredString(row, 'embeddingProfileId'),
        version: requiredString(row, 'embeddingProfileVersion'),
        fingerprint: requiredString(row, 'embeddingProfileFingerprint'),
    });
    if (!embeddingProfile.ok)
        throw embeddingProfile.error;
    return {
        id: requiredNumber(row, 'id'),
        state: generationState(requiredString(row, 'state')),
        identity: {
            repositoryRoot: requiredString(row, 'repositoryRoot'),
            provider: requiredString(row, 'provider'),
            baseUrl: requiredString(row, 'baseUrl'),
            model: requiredString(row, 'model'),
            dimensions: requiredNumber(row, 'dimensions'),
            embeddingProfile: embeddingProfile.value,
            chunkerVersion: requiredString(row, 'chunkerVersion'),
            embeddingTextVersion: requiredString(row, 'embeddingTextVersion'),
            vectorFormat,
        },
        createdAt: requiredString(row, 'createdAt'),
        ...(optionalString(row, 'completedAt')
            ? { completedAt: requiredString(row, 'completedAt') }
            : {}),
        fileCount: requiredNumber(row, 'fileCount'),
        chunkCount: requiredNumber(row, 'chunkCount'),
        ...(failureMessage
            ? { failure: { message: failureMessage, ...(failureCode ? { code: failureCode } : {}) } }
            : {}),
    };
}
function chunkFromRow(row) {
    return {
        id: requiredString(row, 'id'),
        ordinal: requiredNumber(row, 'ordinal'),
        path: requiredString(row, 'path'),
        language: requiredString(row, 'language'),
        startLine: requiredNumber(row, 'startLine'),
        endLine: requiredNumber(row, 'endLine'),
        tokenCount: requiredNumber(row, 'tokenCount'),
        content: requiredString(row, 'content'),
        embeddingText: requiredString(row, 'embeddingText'),
    };
}
function generationSelect(schema) {
    const profileFields = schema >= 2
        ? `embedding_profile_id AS embeddingProfileId,
  embedding_profile_version AS embeddingProfileVersion,
  embedding_profile_fingerprint AS embeddingProfileFingerprint,`
        : `'${GENERIC_EMBEDDING_PROFILE_IDENTITY.id}' AS embeddingProfileId,
  '${GENERIC_EMBEDDING_PROFILE_IDENTITY.version}' AS embeddingProfileVersion,
  '${GENERIC_EMBEDDING_PROFILE_IDENTITY.fingerprint}' AS embeddingProfileFingerprint,`;
    return `
SELECT
  id,
  state,
  repository_root AS repositoryRoot,
  provider,
  base_url AS baseUrl,
  model,
  dimensions,
  ${profileFields}
  chunker_version AS chunkerVersion,
  embedding_text_version AS embeddingTextVersion,
  vector_format AS vectorFormat,
  created_at AS createdAt,
  completed_at AS completedAt,
  file_count AS fileCount,
  chunk_count AS chunkCount,
  failure_code AS failureCode,
  failure_message AS failureMessage
FROM generations`;
}
function schemaVersion(database) {
    const row = database.prepare('PRAGMA user_version').get();
    return row ? requiredNumber(row, 'user_version') : 0;
}
function hasUserSchema(database) {
    return (database
        .prepare("SELECT name FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' LIMIT 1")
        .get() !== undefined);
}
const VERSION_1_COLUMNS = {
    generations: [
        'id',
        'state',
        'repository_root',
        'provider',
        'base_url',
        'model',
        'dimensions',
        'chunker_version',
        'embedding_text_version',
        'vector_format',
        'created_at',
        'completed_at',
        'owner_pid',
        'file_count',
        'chunk_count',
        'failure_code',
        'failure_message',
    ],
    files: ['generation_id', 'path', 'language', 'size', 'content_hash'],
    chunks: [
        'generation_id',
        'id',
        'sequence',
        'ordinal',
        'path',
        'language',
        'start_line',
        'end_line',
        'token_count',
        'content',
        'embedding_text',
        'vector',
    ],
};
function validateVersion1Schema(database) {
    for (const [table, expectedColumns] of Object.entries(VERSION_1_COLUMNS)) {
        const columns = new Set(database
            .prepare(`PRAGMA table_info('${table}')`)
            .all()
            .map((row) => requiredString(row, 'name')));
        if (expectedColumns.some((column) => !columns.has(column))) {
            throw new UnrecognizedIndexDatabaseError();
        }
    }
    for (const [type, name] of [
        ['table', 'chunk_fts'],
        ['trigger', 'chunks_after_insert'],
        ['trigger', 'chunks_after_delete'],
    ]) {
        const present = database
            .prepare('SELECT 1 FROM sqlite_schema WHERE type = ? AND name = ?')
            .get(type, name);
        if (!present)
            throw new UnrecognizedIndexDatabaseError();
    }
}
function statusFromDatabase(database, databasePath) {
    const version = schemaVersion(database);
    if (version > INDEX_SCHEMA_VERSION) {
        throw new UnsupportedIndexSchemaError(version, INDEX_SCHEMA_VERSION);
    }
    if (version === 0) {
        if (hasUserSchema(database))
            throw new UnrecognizedIndexDatabaseError();
        return { databasePath, schemaVersion: 0, state: 'empty' };
    }
    const generationQuery = generationSelect(version);
    const activeRow = database.prepare(`${generationQuery} WHERE state = 'active' LIMIT 1`).get();
    const buildingRow = database
        .prepare(`${generationQuery} WHERE state = 'building' ORDER BY id DESC LIMIT 1`)
        .get();
    const latestRow = database.prepare(`${generationQuery} ORDER BY id DESC LIMIT 1`).get();
    const activeGeneration = activeRow ? generationFromRow(activeRow) : undefined;
    const latestGeneration = latestRow ? generationFromRow(latestRow) : undefined;
    let state = 'empty';
    if (buildingRow)
        state = 'building';
    else if (activeGeneration)
        state = 'ready';
    else if (latestGeneration?.state === 'failed')
        state = 'failed';
    return {
        databasePath,
        schemaVersion: version,
        state,
        ...(activeGeneration ? { activeGeneration } : {}),
        ...(latestGeneration ? { latestGeneration } : {}),
    };
}
function isProcessAlive(pid) {
    if (!Number.isSafeInteger(pid) || pid <= 0)
        return false;
    try {
        process.kill(pid, 0);
        return true;
    }
    catch (error) {
        return error.code !== 'ESRCH';
    }
}
function safeRollback(database) {
    try {
        database.exec('ROLLBACK');
    }
    catch {
        // Preserve the original transaction failure.
    }
}
export class SQLiteIndexStore {
    databasePath;
    database;
    ownerPid;
    constructor(databasePath, database, ownerPid) {
        this.databasePath = databasePath;
        this.database = database;
        this.ownerPid = ownerPid;
    }
    static open(databasePath, ownerPid = process.pid) {
        let database;
        try {
            if (databasePath !== ':memory:')
                mkdirSync(path.dirname(databasePath), { recursive: true });
            database = new DatabaseSync(databasePath, {
                allowExtension: false,
                enableForeignKeyConstraints: true,
            });
            database.exec('PRAGMA busy_timeout = 5000; PRAGMA journal_mode = WAL;');
            const version = schemaVersion(database);
            if (version > INDEX_SCHEMA_VERSION) {
                throw new UnsupportedIndexSchemaError(version, INDEX_SCHEMA_VERSION);
            }
            if (version < INDEX_SCHEMA_VERSION) {
                if (version === 0 && hasUserSchema(database)) {
                    throw new UnrecognizedIndexDatabaseError();
                }
                if (version === 1)
                    validateVersion1Schema(database);
                database.exec('BEGIN IMMEDIATE');
                try {
                    if (version < 1)
                        database.exec(SCHEMA_VERSION_1);
                    if (version < 2)
                        database.exec(SCHEMA_VERSION_2);
                    database.exec(`PRAGMA user_version = ${INDEX_SCHEMA_VERSION}`);
                    database.exec('COMMIT');
                }
                catch (error) {
                    safeRollback(database);
                    throw error;
                }
            }
            return ok(new SQLiteIndexStore(databasePath, database, ownerPid));
        }
        catch (error) {
            database?.close();
            if (error instanceof UnsupportedIndexSchemaError ||
                error instanceof UnrecognizedIndexDatabaseError) {
                return err(error);
            }
            return err(new IndexStorageError('Unable to open or initialize the index database', { databasePath }, { cause: error }));
        }
    }
    status() {
        try {
            return ok(statusFromDatabase(this.database, this.databasePath));
        }
        catch (error) {
            return err(this.storageError('read index status', error));
        }
    }
    beginGeneration(identity, report, createdAt, expectedActiveGenerationId) {
        const embeddingProfile = validateEmbeddingProfileIdentity(identity.embeddingProfile ?? GENERIC_EMBEDDING_PROFILE_IDENTITY);
        if (!embeddingProfile.ok)
            return err(embeddingProfile.error);
        try {
            return ok(this.transaction(() => {
                if (expectedActiveGenerationId !== undefined) {
                    const active = this.database
                        .prepare("SELECT id FROM generations WHERE state = 'active' LIMIT 1")
                        .get();
                    const activeGenerationId = active ? requiredNumber(active, 'id') : null;
                    if (activeGenerationId !== expectedActiveGenerationId) {
                        throw new IndexGenerationChangedError();
                    }
                }
                const building = this.database
                    .prepare("SELECT id, owner_pid AS ownerPid FROM generations WHERE state = 'building'")
                    .get();
                if (building) {
                    const ownerPid = requiredNumber(building, 'ownerPid');
                    if (isProcessAlive(ownerPid))
                        throw new IndexBusyError(ownerPid);
                    const interruptedId = requiredNumber(building, 'id');
                    this.database.prepare('DELETE FROM chunks WHERE generation_id = ?').run(interruptedId);
                    this.database.prepare('DELETE FROM files WHERE generation_id = ?').run(interruptedId);
                    this.database
                        .prepare(`UPDATE generations
                 SET state = 'failed', completed_at = ?, file_count = 0, chunk_count = 0,
                     failure_code = 'index.interrupted', failure_message = 'Index build was interrupted'
                 WHERE id = ?`)
                        .run(createdAt, interruptedId);
                }
                const inserted = this.database
                    .prepare(`INSERT INTO generations (
                 state, repository_root, provider, base_url, model, dimensions,
                 embedding_profile_id, embedding_profile_version,
                 embedding_profile_fingerprint,
                 chunker_version, embedding_text_version, vector_format, created_at, owner_pid
               ) VALUES ('building', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
                    .run(identity.repositoryRoot, identity.provider, identity.baseUrl, identity.model, identity.dimensions, embeddingProfile.value.id, embeddingProfile.value.version, embeddingProfile.value.fingerprint, identity.chunkerVersion, identity.embeddingTextVersion, identity.vectorFormat, createdAt, this.ownerPid);
                const generationId = Number(inserted.lastInsertRowid);
                if (!Number.isSafeInteger(generationId))
                    throw new Error('Invalid generation identifier');
                const insertFile = this.database.prepare(`INSERT INTO files (generation_id, path, language, size, content_hash)
             VALUES (?, ?, ?, ?, ?)`);
                for (const file of report.files) {
                    insertFile.run(generationId, file.path, file.language, file.size, file.contentHash);
                }
                return generationId;
            }));
        }
        catch (error) {
            if (error instanceof IndexBusyError || error instanceof IndexGenerationChangedError) {
                return err(error);
            }
            return err(this.storageError('begin an index generation', error));
        }
    }
    writeChunks(generationId, chunks) {
        try {
            const generation = this.database
                .prepare('SELECT state, dimensions FROM generations WHERE id = ?')
                .get(generationId);
            if (!generation || requiredString(generation, 'state') !== 'building') {
                throw new Error(`Generation ${generationId} is not building`);
            }
            const dimensions = requiredNumber(generation, 'dimensions');
            const encoded = [];
            for (const stored of chunks) {
                const vector = encodeFloat32Vector(stored.vector, dimensions);
                if (!vector.ok)
                    return vector;
                encoded.push({ stored, vector: vector.value });
            }
            this.transaction(() => {
                const currentGeneration = this.database
                    .prepare('SELECT state, dimensions FROM generations WHERE id = ?')
                    .get(generationId);
                if (!currentGeneration ||
                    requiredString(currentGeneration, 'state') !== 'building' ||
                    requiredNumber(currentGeneration, 'dimensions') !== dimensions) {
                    throw new Error(`Generation ${generationId} is not building with the expected identity`);
                }
                const insert = this.database.prepare(`INSERT INTO chunks (
             generation_id, id, sequence, ordinal, path, language, start_line, end_line,
             token_count, content, embedding_text, vector
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
                for (const { stored, vector } of encoded) {
                    const chunk = stored.chunk;
                    insert.run(generationId, chunk.id, stored.sequence, chunk.ordinal, chunk.path, chunk.language, chunk.startLine, chunk.endLine, chunk.tokenCount, chunk.content, chunk.embeddingText, vector);
                }
            });
            return ok(undefined);
        }
        catch (error) {
            return err(this.storageError('write index chunks', error));
        }
    }
    confirmActiveGeneration(generationId) {
        try {
            return ok(this.transaction(() => {
                const building = this.database
                    .prepare("SELECT owner_pid AS ownerPid FROM generations WHERE state = 'building'")
                    .get();
                if (building)
                    throw new IndexBusyError(requiredNumber(building, 'ownerPid'));
                const active = this.database
                    .prepare(`${generationSelect(INDEX_SCHEMA_VERSION)} WHERE state = 'active'`)
                    .get();
                if (!active || requiredNumber(active, 'id') !== generationId) {
                    throw new IndexGenerationChangedError();
                }
                return generationFromRow(active);
            }));
        }
        catch (error) {
            if (error instanceof IndexBusyError || error instanceof IndexGenerationChangedError) {
                return err(error);
            }
            return err(this.storageError('confirm the active index generation', error));
        }
    }
    readGenerationSnapshot(generationId) {
        try {
            const generation = this.database
                .prepare('SELECT id FROM generations WHERE id = ?')
                .get(generationId);
            if (!generation)
                throw new Error(`Generation ${generationId} does not exist`);
            const files = this.database
                .prepare(`SELECT path, language, size, content_hash AS contentHash
           FROM files
           WHERE generation_id = ?
           ORDER BY path`)
                .all(generationId)
                .map((row) => ({
                path: requiredString(row, 'path'),
                language: requiredString(row, 'language'),
                size: requiredNumber(row, 'size'),
                contentHash: requiredString(row, 'contentHash'),
            }));
            const chunks = this.database
                .prepare(`SELECT sequence, id, ordinal, path, language, start_line AS startLine,
                  end_line AS endLine, token_count AS tokenCount, content,
                  embedding_text AS embeddingText
           FROM chunks
           WHERE generation_id = ?
           ORDER BY sequence`)
                .all(generationId)
                .map((row) => ({
                sequence: requiredNumber(row, 'sequence'),
                chunk: chunkFromRow(row),
            }));
            return ok({ generationId, files, chunks });
        }
        catch (error) {
            return err(this.storageError('read an index generation snapshot', error));
        }
    }
    copyChunks(sourceGenerationId, targetGenerationId, chunks) {
        try {
            const sourceIds = new Set();
            const targetSequences = new Set();
            for (const reused of chunks) {
                if (reused.sourceChunkId !== reused.chunk.id) {
                    throw new Error('A reusable chunk must retain its exact chunk identifier');
                }
                if (sourceIds.has(reused.sourceChunkId) || targetSequences.has(reused.sequence)) {
                    throw new Error('Reused chunks must have unique source IDs and target sequences');
                }
                sourceIds.add(reused.sourceChunkId);
                targetSequences.add(reused.sequence);
            }
            this.transaction(() => {
                const identitySelect = `
          SELECT state, repository_root AS repositoryRoot, provider, base_url AS baseUrl, model,
                 dimensions, chunker_version AS chunkerVersion,
                 embedding_profile_id AS embeddingProfileId,
                 embedding_profile_version AS embeddingProfileVersion,
                 embedding_profile_fingerprint AS embeddingProfileFingerprint,
                 embedding_text_version AS embeddingTextVersion,
                 vector_format AS vectorFormat
          FROM generations
          WHERE id = ?`;
                const source = this.database.prepare(identitySelect).get(sourceGenerationId);
                const target = this.database.prepare(identitySelect).get(targetGenerationId);
                if (!source)
                    throw new Error(`Source generation ${sourceGenerationId} does not exist`);
                const sourceState = requiredString(source, 'state');
                if (sourceState !== 'active' && sourceState !== 'superseded') {
                    throw new Error(`Source generation ${sourceGenerationId} is not reusable`);
                }
                if (!target || requiredString(target, 'state') !== 'building') {
                    throw new Error(`Target generation ${targetGenerationId} is not building`);
                }
                const identityKeys = [
                    'repositoryRoot',
                    'provider',
                    'baseUrl',
                    'model',
                    'embeddingProfileId',
                    'embeddingProfileVersion',
                    'embeddingProfileFingerprint',
                    'chunkerVersion',
                    'embeddingTextVersion',
                    'vectorFormat',
                ];
                const identitiesMatch = identityKeys.every((key) => requiredString(source, key) === requiredString(target, key)) && requiredNumber(source, 'dimensions') === requiredNumber(target, 'dimensions');
                if (!identitiesMatch) {
                    throw new Error('Source and target generation vector identities do not match');
                }
                const dimensions = requiredNumber(source, 'dimensions');
                const copy = this.database.prepare(`INSERT INTO chunks (
             generation_id, id, sequence, ordinal, path, language, start_line, end_line,
             token_count, content, embedding_text, vector
           )
           SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, source.vector
           FROM chunks AS source
           WHERE source.generation_id = ? AND source.id = ?
             AND source.ordinal = ? AND source.path = ? AND source.language = ?
             AND source.start_line = ? AND source.end_line = ? AND source.token_count = ?
             AND source.content = ? AND source.embedding_text = ?
             AND length(source.vector) = ?`);
                for (const reused of chunks) {
                    const chunk = reused.chunk;
                    const copied = copy.run(targetGenerationId, chunk.id, reused.sequence, chunk.ordinal, chunk.path, chunk.language, chunk.startLine, chunk.endLine, chunk.tokenCount, chunk.content, chunk.embeddingText, sourceGenerationId, reused.sourceChunkId, chunk.ordinal, chunk.path, chunk.language, chunk.startLine, chunk.endLine, chunk.tokenCount, chunk.content, chunk.embeddingText, dimensions * Float32Array.BYTES_PER_ELEMENT);
                    if (copied.changes !== 1) {
                        throw new Error(`Reusable source chunk ${reused.sourceChunkId} did not match exactly`);
                    }
                }
            });
            return ok(undefined);
        }
        catch (error) {
            return err(this.storageError('copy reusable index chunks', error));
        }
    }
    activateGeneration(generationId, completedAt) {
        try {
            const summary = this.transaction(() => {
                const generation = this.database
                    .prepare("SELECT id FROM generations WHERE id = ? AND state = 'building'")
                    .get(generationId);
                if (!generation)
                    throw new Error(`Generation ${generationId} is not building`);
                const fileCount = requiredNumber(this.database
                    .prepare('SELECT COUNT(*) AS count FROM files WHERE generation_id = ?')
                    .get(generationId) ?? {}, 'count');
                const chunkCount = requiredNumber(this.database
                    .prepare('SELECT COUNT(*) AS count FROM chunks WHERE generation_id = ?')
                    .get(generationId) ?? {}, 'count');
                this.database
                    .prepare("UPDATE generations SET state = 'superseded' WHERE state = 'active'")
                    .run();
                this.database
                    .prepare(`UPDATE generations
             SET state = 'active', completed_at = ?, owner_pid = NULL,
                 file_count = ?, chunk_count = ?
             WHERE id = ? AND state = 'building'`)
                    .run(completedAt, fileCount, chunkCount, generationId);
                const row = this.database
                    .prepare(`${generationSelect(INDEX_SCHEMA_VERSION)} WHERE id = ?`)
                    .get(generationId);
                if (!row)
                    throw new Error(`Activated generation ${generationId} disappeared`);
                return generationFromRow(row);
            });
            return ok(summary);
        }
        catch (error) {
            return err(this.storageError('activate an index generation', error));
        }
    }
    failGeneration(generationId, error, failedAt) {
        try {
            const serialized = sanitizeError(error);
            this.transaction(() => {
                const generation = this.database
                    .prepare('SELECT state FROM generations WHERE id = ?')
                    .get(generationId);
                if (!generation || requiredString(generation, 'state') !== 'building') {
                    throw new Error(`Generation ${generationId} is not building`);
                }
                this.database.prepare('DELETE FROM chunks WHERE generation_id = ?').run(generationId);
                this.database.prepare('DELETE FROM files WHERE generation_id = ?').run(generationId);
                this.database
                    .prepare(`UPDATE generations
             SET state = 'failed', completed_at = ?, owner_pid = NULL,
                 file_count = 0, chunk_count = 0, failure_code = ?, failure_message = ?
             WHERE id = ? AND state = 'building'`)
                    .run(failedAt, serialized.code ?? null, serialized.message, generationId);
            });
            return ok(undefined);
        }
        catch (storageFailure) {
            return err(this.storageError('record a failed index generation', storageFailure));
        }
    }
    close() {
        this.database.close();
    }
    transaction(operation) {
        this.database.exec('BEGIN IMMEDIATE');
        try {
            const value = operation();
            this.database.exec('COMMIT');
            return value;
        }
        catch (error) {
            safeRollback(this.database);
            throw error;
        }
    }
    storageError(action, error) {
        if (error instanceof IndexStorageError)
            return error;
        return new IndexStorageError(`Unable to ${action}`, { databasePath: this.databasePath }, { cause: error });
    }
}
export function readIndexStatus(databasePath) {
    if (!existsSync(databasePath))
        return ok({ databasePath, state: 'not-created' });
    let database;
    try {
        database = new DatabaseSync(databasePath, {
            allowExtension: false,
            enableForeignKeyConstraints: true,
            readOnly: true,
        });
        database.exec('PRAGMA busy_timeout = 5000; PRAGMA query_only = ON;');
        return ok(statusFromDatabase(database, databasePath));
    }
    catch (error) {
        if (error instanceof UnsupportedIndexSchemaError ||
            error instanceof UnrecognizedIndexDatabaseError) {
            return err(error);
        }
        return err(new IndexStorageError('Unable to read index status', { databasePath }, { cause: error }));
    }
    finally {
        database?.close();
    }
}
//# sourceMappingURL=sqlite-store.js.map