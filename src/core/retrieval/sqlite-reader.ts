import { DatabaseSync } from 'node:sqlite';
import { decodeFloat32VectorView } from '../indexing/index.js';
import { err, ok, type Result } from '../result/index.js';
import { RetrievalStorageError } from './errors.js';
import type { StoredSemanticChunk } from './types.js';

function requiredString(row: Record<string, unknown>, key: string): string {
  const value = row[key];
  if (typeof value !== 'string') throw new Error(`Search row field ${key} is not text`);
  return value;
}

function requiredNumber(row: Record<string, unknown>, key: string): number {
  const value = row[key];
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new Error(`Search row field ${key} is not a safe integer`);
  }
  return value;
}

export function readActiveGenerationChunks(
  databasePath: string,
  generationId: number,
  dimensions: number,
): Result<readonly StoredSemanticChunk[]> {
  let database: DatabaseSync | undefined;
  try {
    database = new DatabaseSync(databasePath, {
      allowExtension: false,
      enableForeignKeyConstraints: true,
      readOnly: true,
    });
    database.exec('PRAGMA busy_timeout = 5000; PRAGMA query_only = ON;');
    const rows = database
      .prepare(
        `SELECT sequence, id, ordinal, path, language, start_line AS startLine,
                end_line AS endLine, token_count AS tokenCount, content, vector
         FROM chunks
         WHERE generation_id = ?
         ORDER BY sequence`,
      )
      .all(generationId);
    const chunks: StoredSemanticChunk[] = [];
    for (const row of rows) {
      const bytes = row.vector;
      if (!(bytes instanceof Uint8Array)) throw new Error('Search row vector is not binary data');
      const decoded = decodeFloat32VectorView(bytes, dimensions);
      if (!decoded.ok) return decoded;
      chunks.push({
        sequence: requiredNumber(row, 'sequence'),
        id: requiredString(row, 'id'),
        ordinal: requiredNumber(row, 'ordinal'),
        path: requiredString(row, 'path'),
        language: requiredString(row, 'language'),
        startLine: requiredNumber(row, 'startLine'),
        endLine: requiredNumber(row, 'endLine'),
        tokenCount: requiredNumber(row, 'tokenCount'),
        content: requiredString(row, 'content'),
        vector: decoded.value,
      });
    }
    return ok(chunks);
  } catch (error) {
    return err(
      new RetrievalStorageError(
        'Unable to read active index vectors',
        { databasePath, generationId },
        { cause: error },
      ),
    );
  } finally {
    database?.close();
  }
}
