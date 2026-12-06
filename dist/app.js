import { checkHealth, buildRepositoryIndex, createEmbeddingInputProfile, getRepositoryIndexStatus, OpenAICompatibleEmbeddingProvider, prepareEmbeddingInputs, searchRepository, } from './core/index.js';
import { previewRepository, scanAndExtractRepository } from './core/index.js';
export function createSemanticCodeService(config, provider = new OpenAICompatibleEmbeddingProvider(config.embedding), indexingDependencies = {}, retrievalDependencies = {}) {
    const configuredProfile = createEmbeddingInputProfile(config.embedding.profile);
    if (!configuredProfile.ok)
        throw configuredProfile.error;
    const embeddingProfile = configuredProfile.value;
    const resolvedIndexingDependencies = {
        ...indexingDependencies,
        embeddingProfile: indexingDependencies.embeddingProfile ?? embeddingProfile,
    };
    const resolvedRetrievalDependencies = {
        ...retrievalDependencies,
        embeddingProfile: retrievalDependencies.embeddingProfile ?? embeddingProfile,
    };
    return {
        health: async () => checkHealth(config, provider, embeddingProfile),
        previewIndex: async (options) => previewRepository(config, options),
        extractIndex: (options) => scanAndExtractRepository(config, options, indexingDependencies),
        buildIndex: (options) => buildRepositoryIndex(config, provider, options, resolvedIndexingDependencies),
        indexStatus: () => getRepositoryIndexStatus(config.databasePath),
        search: (query, options) => searchRepository(config, provider, query, options, resolvedRetrievalDependencies),
        embeddingTest: async (text = 'semantic-code-mcp connectivity test', signal) => {
            const prepared = await prepareEmbeddingInputs(embeddingProfile, [text], 'diagnostic');
            if (!prepared.ok)
                throw prepared.error;
            const [vector] = await provider.embed([...prepared.value], signal);
            if (!vector)
                throw new Error('Embedding provider returned no vector');
            return { dimensions: vector.length };
        },
        close: () => Promise.resolve(),
    };
}
//# sourceMappingURL=app.js.map