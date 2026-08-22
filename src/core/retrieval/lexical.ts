import { DatabaseSync } from 'node:sqlite';
import { err, ok, type Result } from '../result/index.js';
import { InvalidSemanticSearchOptionsError, RetrievalStorageError } from './errors.js';
import {
  MAXIMUM_LEXICAL_QUERY_TERMS,
  type LexicalSearchEngine,
  type LexicalSearchMatch,
  type LexicalSearchRequest,
} from './types.js';

const LEXICAL_TOKEN_PATTERN = /[\p{L}\p{N}_]+/gu;

function requiredInteger(row: Record<string, unknown>, key: string): number {
  const value = row[key];
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) {
    throw new Error(`Lexical search row field ${key} is not a safe integer`);
  }
  return value;
}

function requiredFiniteNumber(row: Record<string, unknown>, key: string): number {
  const value = row[key];
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Lexical search row field ${key} is not finite`);
  }
  return value;
}

export function buildLexicalMatchExpression(query: string): string | undefined {
  const tokens: string[] = [];
  const seen = new Set<string>();
  for (const match of query.matchAll(LEXICAL_TOKEN_PATTERN)) {
    const token = match[0];
    const key = token.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    tokens.push(`"${token.replaceAll('"', '""')}"`);
    if (tokens.length >= MAXIMUM_LEXICAL_QUERY_TERMS) break;
  }
  return tokens.length === 0 ? undefined : tokens.join(' OR ');
}

function escapeLike(value: string): string {
  return value.replaceAll('\\', '\\\\').replaceAll('%', '\\%').replaceAll('_', '\\_');
}

function pathConstraint(paths: readonly string[]): { sql: string; parameters: string[] } {
  if (paths.length === 0 || paths.includes('')) return { sql: '', parameters: [] };
  const parameters: string[] = [];
  const clauses = paths.map((filter) => {
    parameters.push(filter, `${escapeLike(filter)}/%`);
    return `(chunks.path = ? OR chunks.path LIKE ? ESCAPE '\\')`;
  });
  return { sql: `AND (${clauses.join(' OR ')})`, parameters };
}

export class SQLiteFts5LexicalSearch implements LexicalSearchEngine {
  public search(request: LexicalSearchRequest): Result<readonly LexicalSearchMatch[]> {
    let database: DatabaseSync | undefined;
    let databasePath: string | undefined;
    let generationId: number | undefined;
    try {
      const inputRequest: unknown = request;
      if (typeof inputRequest !== 'object' || inputRequest === null) {
        return err(
          new InvalidSemanticSearchOptionsError('Lexical search request must be an object'),
        );
      }
      databasePath = request.databasePath;
      generationId = request.generationId;
      if (typeof databasePath !== 'string' || databasePath.trim() === '') {
        return err(
          new InvalidSemanticSearchOptionsError('Lexical search database path must not be empty'),
        );
      }
      if (!Number.isSafeInteger(generationId) || generationId <= 0) {
        return err(
          new InvalidSemanticSearchOptionsError(
            'Lexical search generation must be a positive integer',
          ),
        );
      }
      if (!Number.isSafeInteger(request.limit) || request.limit <= 0) {
        return err(new InvalidSemanticSearchOptionsError('Lexical search limit must be positive'));
      }
      if (typeof request.query !== 'string') {
        return err(new InvalidSemanticSearchOptionsError('Lexical search query must be text'));
      }
      const inputPaths: unknown = request.paths;
      if (
        !Array.isArray(inputPaths) ||
        inputPaths.some((candidate: unknown) => typeof candidate !== 'string')
      ) {
        return err(new InvalidSemanticSearchOptionsError('Lexical search paths must be text'));
      }
      const expression = buildLexicalMatchExpression(request.query);
      if (!expression) return ok([]);

      database = new DatabaseSync(databasePath, {
        allowExtension: false,
        enableForeignKeyConstraints: true,
        readOnly: true,
      });
      database.exec('PRAGMA busy_timeout = 5000; PRAGMA query_only = ON;');
      const paths = pathConstraint(request.paths);
      const rows = database
        .prepare(
          `SELECT chunks.sequence AS key, -bm25(chunk_fts) AS score
           FROM chunk_fts
           INNER JOIN chunks
             ON chunks.generation_id = chunk_fts.generation_id
            AND chunks.id = chunk_fts.chunk_id
           WHERE chunk_fts MATCH ?
             AND chunks.generation_id = ?
             ${paths.sql}
           ORDER BY bm25(chunk_fts), chunks.sequence
           LIMIT ?`,
        )
        .all(expression, generationId, ...paths.parameters, request.limit);
      const keys = new Set<number>();
      const matches: LexicalSearchMatch[] = [];
      for (const row of rows) {
        const key = requiredInteger(row, 'key');
        if (key < 0 || keys.has(key)) throw new Error('Lexical search returned duplicate keys');
        keys.add(key);
        matches.push({ key, score: requiredFiniteNumber(row, 'score') });
      }
      return ok(matches);
    } catch (error) {
      return err(
        new RetrievalStorageError(
          'Unable to search active index terms',
          {
            ...(databasePath === undefined ? {} : { databasePath }),
            ...(generationId === undefined ? {} : { generationId }),
          },
          { cause: error },
        ),
      );
    } finally {
      database?.close();
    }
  }
}
