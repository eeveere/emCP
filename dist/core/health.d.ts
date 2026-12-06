import type { RuntimeConfig } from '../config/index.js';
import { type EmbeddingIdentity, type EmbeddingInputProfile, type EmbeddingProfileIdentity, type EmbeddingProvider, type EmbeddingProviderDiagnostics } from './embedding/index.js';
import { type IndexStatus } from './indexing/index.js';
export interface HealthReport {
    serverVersion: string;
    repositoryRoot: string;
    databasePath: string;
    embedding: {
        reachable: boolean;
        configuredModel: string;
        endpoint: string;
        profile?: EmbeddingProfileIdentity;
        configuredBatchSize?: number;
        effectiveBatchSize?: number;
        maximumBatchInputs?: number;
        maximumInputTokens?: number;
        adaptiveBatching?: boolean;
        diagnostics?: EmbeddingProviderDiagnostics;
        identity?: EmbeddingIdentity;
        error?: string;
    };
    index: IndexStatus & {
        error?: string;
    };
}
export declare function checkHealth(config: RuntimeConfig, provider: EmbeddingProvider, profile?: EmbeddingInputProfile): Promise<HealthReport>;
//# sourceMappingURL=health.d.ts.map