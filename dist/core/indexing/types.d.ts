import type { ExtractionDependencies, ExtractionReport } from '../extraction/index.js';
import type { EmbeddingIdentity, EmbeddingInputProfile, EmbeddingOperationSummary, EmbeddingProfileIdentity } from '../embedding/index.js';
import type { AsyncResult, Result } from '../result/index.js';
import type { PreviewOptions, SkippedFile } from '../scanning/index.js';
export declare const INDEX_SCHEMA_VERSION = 2;
export declare const VECTOR_FORMAT_VERSION = "float32-le-v1";
export type IndexGenerationState = 'active' | 'building' | 'failed' | 'superseded';
export type IndexState = 'building' | 'empty' | 'failed' | 'not-created' | 'ready';
export interface IndexIdentity extends EmbeddingIdentity {
    embeddingProfile?: EmbeddingProfileIdentity;
    repositoryRoot: string;
    chunkerVersion: string;
    embeddingTextVersion: string;
    vectorFormat: typeof VECTOR_FORMAT_VERSION;
}
export interface IndexGenerationFailure {
    message: string;
    code?: string;
}
export interface IndexGenerationSummary {
    id: number;
    state: IndexGenerationState;
    identity: IndexIdentity;
    createdAt: string;
    completedAt?: string;
    fileCount: number;
    chunkCount: number;
    failure?: IndexGenerationFailure;
}
export interface IndexStatus {
    databasePath: string;
    schemaVersion?: number;
    state: IndexState;
    activeGeneration?: IndexGenerationSummary;
    latestGeneration?: IndexGenerationSummary;
}
export type IndexBuildPhase = 'extracting' | 'identifying' | 'embedding' | 'committing';
export type IndexBuildMode = 'full' | 'incremental';
export interface IndexBuildProgress {
    phase: IndexBuildPhase;
    completedChunks: number;
    totalChunks: number;
}
export interface IndexBuildOptions extends PreviewOptions {
    force?: boolean;
    signal?: AbortSignal;
    onProgress?: (progress: IndexBuildProgress) => Promise<void> | void;
}
export interface IndexBuildReport {
    databasePath: string;
    generation: IndexGenerationSummary;
    mode?: IndexBuildMode;
    generationChanged?: boolean;
    changes?: IndexChangeSummary;
    embedding?: EmbeddingOperationSummary;
    scannedFileCount: number;
    skippedFiles: readonly SkippedFile[];
    warnings: readonly string[];
}
export interface IndexChangeSummary {
    addedFileCount: number;
    modifiedFileCount: number;
    deletedFileCount: number;
    unchangedFileCount: number;
    embeddedChunkCount: number;
    reusedChunkCount: number;
}
export interface IndexingDependencies extends ExtractionDependencies {
    embeddingProfile?: EmbeddingInputProfile;
    now?: () => Date;
    ownerPid?: number;
}
export interface StoredIndexChunk {
    sequence: number;
    chunk: ExtractionReport['chunks'][number];
    vector: readonly number[];
}
export interface IndexedFileSnapshot {
    path: string;
    language: string;
    size: number;
    contentHash: string;
}
export interface IndexedChunkSnapshot {
    sequence: number;
    chunk: ExtractionReport['chunks'][number];
}
export interface IndexGenerationSnapshot {
    generationId: number;
    files: readonly IndexedFileSnapshot[];
    chunks: readonly IndexedChunkSnapshot[];
}
export interface ReusedIndexChunk {
    sourceChunkId: string;
    sequence: number;
    chunk: ExtractionReport['chunks'][number];
}
export interface IndexStore {
    status(): Result<IndexStatus>;
    beginGeneration(identity: IndexIdentity, report: ExtractionReport, createdAt: string, expectedActiveGenerationId?: number | null): Result<number>;
    writeChunks(generationId: number, chunks: readonly StoredIndexChunk[]): Result<void>;
    activateGeneration(generationId: number, completedAt: string): Result<IndexGenerationSummary>;
    failGeneration(generationId: number, error: unknown, failedAt: string): Result<void>;
    close(): void;
}
export interface IncrementalIndexStore extends IndexStore {
    confirmActiveGeneration(generationId: number): Result<IndexGenerationSummary>;
    readGenerationSnapshot(generationId: number): Result<IndexGenerationSnapshot>;
    copyChunks(sourceGenerationId: number, targetGenerationId: number, chunks: readonly ReusedIndexChunk[]): Result<void>;
}
export type BuildRepositoryIndex = (options?: IndexBuildOptions) => AsyncResult<IndexBuildReport>;
//# sourceMappingURL=types.d.ts.map