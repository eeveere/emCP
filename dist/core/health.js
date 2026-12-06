import { createEmbeddingInputProfile, EmbeddingError, prepareEmbeddingInputs, validateEmbeddingProfileIdentity, } from './embedding/index.js';
import { readIndexStatus } from './indexing/index.js';
import { snapshotEmbeddingProviderDiagnostics } from './embedding/diagnostics.js';
import { sanitizeError } from './result/index.js';
import { SERVER_VERSION } from './version.js';
export async function checkHealth(config, provider, profile) {
    const status = readIndexStatus(config.databasePath);
    const index = status.ok
        ? status.value
        : {
            databasePath: config.databasePath,
            state: 'failed',
            error: sanitizeError(status.error).message,
        };
    const configuredProfile = profile
        ? { ok: true, value: profile }
        : createEmbeddingInputProfile(config.embedding.profile);
    if (!configuredProfile.ok)
        throw configuredProfile.error;
    const embeddingProfile = configuredProfile.value;
    const profileIdentity = validateEmbeddingProfileIdentity(embeddingProfile.identity);
    if (!profileIdentity.ok)
        throw profileIdentity.error;
    const diagnostics = () => snapshotEmbeddingProviderDiagnostics(provider);
    const common = {
        configuredModel: config.embedding.model,
        endpoint: config.embedding.baseUrl,
        profile: profileIdentity.value,
        configuredBatchSize: config.embedding.batchSize,
        effectiveBatchSize: Math.min(config.embedding.batchSize, config.embedding.maximumBatchInputs ?? config.embedding.batchSize),
        ...(config.embedding.maximumBatchInputs === undefined
            ? {}
            : { maximumBatchInputs: config.embedding.maximumBatchInputs }),
        ...(config.embedding.maximumInputTokens === undefined
            ? {}
            : { maximumInputTokens: config.embedding.maximumInputTokens }),
        adaptiveBatching: config.embedding.adaptiveBatching,
    };
    try {
        const diagnostic = await prepareEmbeddingInputs(embeddingProfile, ['semantic-code-mcp health probe'], 'diagnostic');
        if (!diagnostic.ok)
            throw diagnostic.error;
        const identity = await provider.identify(undefined, diagnostic.value[0]);
        const providerDiagnostics = diagnostics();
        return {
            serverVersion: SERVER_VERSION,
            repositoryRoot: config.root,
            databasePath: config.databasePath,
            embedding: {
                reachable: true,
                ...common,
                identity,
                ...(providerDiagnostics ? { diagnostics: providerDiagnostics } : {}),
            },
            index,
        };
    }
    catch (error) {
        const providerDiagnostics = diagnostics();
        return {
            serverVersion: SERVER_VERSION,
            repositoryRoot: config.root,
            databasePath: config.databasePath,
            embedding: {
                reachable: false,
                ...common,
                error: error instanceof EmbeddingError
                    ? error.message
                    : 'Embedding provider health check failed',
                ...(providerDiagnostics ? { diagnostics: providerDiagnostics } : {}),
            },
            index,
        };
    }
}
//# sourceMappingURL=health.js.map