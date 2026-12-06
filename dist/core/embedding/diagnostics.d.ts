import type { EmbeddingOperationSummary, EmbeddingProfileIdentity, EmbeddingProvider, EmbeddingProviderDiagnostics } from './types.js';
export interface EmbeddingOperationSettings {
    batchSize: number;
    maximumBatchInputs?: number | undefined;
    maximumInputTokens?: number | undefined;
    adaptiveBatching: boolean;
}
export declare function snapshotEmbeddingProviderDiagnostics(provider: EmbeddingProvider): EmbeddingProviderDiagnostics | undefined;
export declare class EmbeddingOperationDiagnosticsCollector {
    private readonly settings;
    private adaptiveSplitCount;
    private readonly successfulBatchSizes;
    constructor(profileIdentity: EmbeddingProfileIdentity, settings: EmbeddingOperationSettings);
    private readonly profileIdentity;
    capture(provider: EmbeddingProvider): void;
    summary(): EmbeddingOperationSummary;
}
//# sourceMappingURL=diagnostics.d.ts.map