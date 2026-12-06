import type { RepositoryConfig } from '../../config/index.js';
import type { AsyncResult, Result } from '../result/index.js';
import type { PreviewOptions, RepositoryFileSystem, ScanReport, ScannedFile, SkippedFile } from '../scanning/index.js';
export declare const CHUNKER_VERSION = "line-aware-v1";
export declare const EMBEDDING_TEXT_VERSION = "chunk-context-v1";
export type ChunkingOptions = RepositoryConfig['chunking'];
export interface ExtractedChunk {
    id: string;
    ordinal: number;
    path: string;
    language: string;
    startLine: number;
    endLine: number;
    tokenCount: number;
    content: string;
    embeddingText: string;
}
export interface FileExtraction {
    path: string;
    language: string;
    size: number;
    contentHash: string;
    chunks: readonly ExtractedChunk[];
}
export interface ExtractionReport {
    repositoryRoot: string;
    scannedFileCount: number;
    extractedFileCount: number;
    chunkCount: number;
    chunkerVersion: typeof CHUNKER_VERSION;
    files: readonly FileExtraction[];
    chunks: readonly ExtractedChunk[];
    skippedFiles: readonly SkippedFile[];
    warnings: readonly string[];
}
export type ExtractedChunkMetadata = Omit<ExtractedChunk, 'content' | 'embeddingText'>;
export interface ExtractionSummary {
    repositoryRoot: string;
    scannedFileCount: number;
    extractedFileCount: number;
    chunkCount: number;
    chunkerVersion: typeof CHUNKER_VERSION;
    chunks: readonly ExtractedChunkMetadata[];
    truncatedChunkCount: number;
    skippedFiles: readonly SkippedFile[];
    warnings: readonly string[];
}
export interface FileExtractor {
    extract(file: ScannedFile, options: ChunkingOptions): Result<readonly ExtractedChunk[]> | AsyncResult<readonly ExtractedChunk[]>;
}
export interface ExtractionDependencies {
    extractor?: FileExtractor;
    fileSystem?: RepositoryFileSystem;
}
export type ScanAndExtractOptions = PreviewOptions;
export type ExtractScanReport = (scan: ScanReport, options: ChunkingOptions, extractor?: FileExtractor) => AsyncResult<ExtractionReport>;
//# sourceMappingURL=types.d.ts.map