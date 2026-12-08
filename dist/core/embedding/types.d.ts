import type { AsyncResult, Result } from '../result/index.js';
export interface EmbeddingIdentity {
    provider: string;
    baseUrl: string;
    model: string;
    dimensions: number;
}
/** The configured part of an embedding identity, known without contacting the endpoint. */
export type EmbeddingEndpointDescription = Omit<EmbeddingIdentity, 'dimensions'>;
export interface EmbeddingProvider {
    identify(signal?: AbortSignal, diagnosticInput?: string): Promise<EmbeddingIdentity>;
    embed(inputs: string[], signal?: AbortSignal): Promise<number[][]>;
    diagnostics?(): EmbeddingProviderDiagnostics;
    /**
     * Optional. Returns provider, base URL, and model without a request. When present, search
     * checks these locally and verifies dimensions from the query vector, instead of embedding a
     * separate dimension probe before every query.
     */
    describe?(): EmbeddingEndpointDescription;
}
export type EmbeddingPurpose = 'diagnostic' | 'document' | 'query';
export interface EmbeddingProfileIdentity {
    id: string;
    version: string;
    fingerprint: string;
}
export interface EmbeddingProfileCapabilities {
    maximumBatchInputs?: number | undefined;
    maximumInputTokens?: number | undefined;
}
export interface EmbeddingInputProfile {
    readonly identity: EmbeddingProfileIdentity;
    readonly capabilities?: EmbeddingProfileCapabilities;
    prepare(input: string, purpose: EmbeddingPurpose): Result<string> | AsyncResult<string>;
}
export type EmbeddingProfileConfiguration = {
    id: 'generic';
} | {
    id: 'nomic-v1.5';
} | {
    id: 'custom';
    documentPrefix: string;
    queryPrefix: string;
    diagnosticPrefix: string;
};
export interface EmbeddingProviderDiagnostics {
    configuredBatchSize: number;
    effectiveBatchSize: number;
    adaptiveBatching: boolean;
    totalAdaptiveSplitCount: number;
    lastAdaptiveSplitCount: number;
    lastSuccessfulBatchSizes: readonly number[];
}
export interface EmbeddingOperationSummary {
    profile: EmbeddingProfileIdentity;
    configuredBatchSize: number;
    effectiveBatchSize: number;
    maximumBatchInputs?: number;
    maximumInputTokens?: number;
    adaptiveBatching: boolean;
    adaptiveSplitCount: number;
    successfulBatchSizes: readonly number[];
}
export interface OpenAICompatibleEmbeddingOptions {
    baseUrl: string;
    model: string;
    apiKey?: string | undefined;
    batchSize?: number;
    maximumBatchInputs?: number | undefined;
    maximumInputTokens?: number | undefined;
    adaptiveBatching?: boolean;
    timeoutMs?: number;
    maximumRetries?: number;
    retryBaseDelayMs?: number;
    fetch?: typeof globalThis.fetch;
}
export type PrepareEmbeddingInputs = (profile: EmbeddingInputProfile, inputs: readonly string[], purpose: EmbeddingPurpose) => AsyncResult<readonly string[]>;
//# sourceMappingURL=types.d.ts.map