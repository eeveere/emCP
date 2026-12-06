import type { RuntimeConfig } from '../../config/index.js';
import { type AsyncResult } from '../result/index.js';
import { type ChunkingOptions, type ExtractionDependencies, type ExtractionReport, type ExtractionSummary, type FileExtractor, type ScanAndExtractOptions } from './types.js';
import type { ScanReport } from '../scanning/index.js';
export declare function extractScanReport(scan: ScanReport, options: ChunkingOptions, extractor?: FileExtractor): AsyncResult<ExtractionReport>;
export declare function scanAndExtractRepository(config: RuntimeConfig, options?: ScanAndExtractOptions, dependencies?: ExtractionDependencies): AsyncResult<ExtractionReport>;
export declare function summarizeExtractionReport(report: ExtractionReport, maximumChunks?: number): ExtractionSummary;
//# sourceMappingURL=extract.d.ts.map