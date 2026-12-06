import { type Result } from '../result/index.js';
import { type ChunkingOptions, type ExtractedChunk } from './types.js';
import type { ScannedFile } from '../scanning/index.js';
export declare function estimateTokenCount(content: string): number;
export declare function extractScannedFile(file: ScannedFile, options: ChunkingOptions): Result<readonly ExtractedChunk[]>;
export declare class LineAwareFileExtractor {
    extract(file: ScannedFile, options: ChunkingOptions): Result<readonly ExtractedChunk[]>;
    readonly version = "line-aware-v1";
}
//# sourceMappingURL=line-aware.d.ts.map