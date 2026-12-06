import type { ExtractionReport } from '../extraction/index.js';
import { type Result } from '../result/index.js';
import { type IndexGenerationSnapshot, type IndexGenerationSummary, type IndexIdentity, type IndexStatus, type IncrementalIndexStore, type ReusedIndexChunk, type StoredIndexChunk } from './types.js';
export declare class SQLiteIndexStore implements IncrementalIndexStore {
    private readonly databasePath;
    private readonly database;
    private readonly ownerPid;
    private constructor();
    static open(databasePath: string, ownerPid?: number): Result<SQLiteIndexStore>;
    status(): Result<IndexStatus>;
    beginGeneration(identity: IndexIdentity, report: ExtractionReport, createdAt: string, expectedActiveGenerationId?: number | null): Result<number>;
    writeChunks(generationId: number, chunks: readonly StoredIndexChunk[]): Result<void>;
    confirmActiveGeneration(generationId: number): Result<IndexGenerationSummary>;
    readGenerationSnapshot(generationId: number): Result<IndexGenerationSnapshot>;
    copyChunks(sourceGenerationId: number, targetGenerationId: number, chunks: readonly ReusedIndexChunk[]): Result<void>;
    activateGeneration(generationId: number, completedAt: string): Result<IndexGenerationSummary>;
    failGeneration(generationId: number, error: unknown, failedAt: string): Result<void>;
    close(): void;
    private transaction;
    private storageError;
}
export declare function readIndexStatus(databasePath: string): Result<IndexStatus>;
//# sourceMappingURL=sqlite-store.d.ts.map