import type { RuntimeConfig } from './config/index.js';
import { type EmbeddingProvider, type ExtractionReport, type HealthReport, type IndexBuildOptions, type IndexBuildReport, type IndexingDependencies, type IndexPreview, type IndexStatus, type PreviewOptions, type RetrievalDependencies, type SemanticSearchOptions, type SemanticSearchReport } from './core/index.js';
import { type AsyncResult } from './core/index.js';
export interface SemanticCodeService {
    health(): Promise<HealthReport>;
    previewIndex(options?: PreviewOptions): Promise<IndexPreview>;
    extractIndex(options?: PreviewOptions): AsyncResult<ExtractionReport>;
    buildIndex(options?: IndexBuildOptions): AsyncResult<IndexBuildReport>;
    indexStatus(): AsyncResult<IndexStatus>;
    search(query: string, options?: SemanticSearchOptions): AsyncResult<SemanticSearchReport>;
    embeddingTest(text?: string, signal?: AbortSignal): Promise<{
        dimensions: number;
    }>;
    close(): Promise<void>;
}
export declare function createSemanticCodeService(config: RuntimeConfig, provider?: EmbeddingProvider, indexingDependencies?: IndexingDependencies, retrievalDependencies?: RetrievalDependencies): SemanticCodeService;
//# sourceMappingURL=app.d.ts.map