import type { EmbeddingEndpointDescription, EmbeddingIdentity, EmbeddingProvider, EmbeddingProviderDiagnostics, OpenAICompatibleEmbeddingOptions } from './types.js';
export declare class OpenAICompatibleEmbeddingProvider implements EmbeddingProvider {
    private readonly options;
    private dimensions?;
    private totalAdaptiveSplitCount;
    private lastAdaptiveSplitCount;
    private lastSuccessfulBatchSizes;
    constructor(options: OpenAICompatibleEmbeddingOptions);
    describe(): EmbeddingEndpointDescription;
    identify(signal?: AbortSignal, diagnosticInput?: string): Promise<EmbeddingIdentity>;
    embed(inputs: string[], signal?: AbortSignal): Promise<number[][]>;
    diagnostics(): EmbeddingProviderDiagnostics;
    private requestAdaptiveBatch;
    private requestBatch;
    private requestOnce;
}
//# sourceMappingURL=openai-compatible.d.ts.map