import type { RuntimeConfig } from './config/index.js';
import {
  checkHealth,
  buildRepositoryIndex,
  createEmbeddingInputProfile,
  getRepositoryIndexStatus,
  OpenAICompatibleEmbeddingProvider,
  prepareEmbeddingInputs,
  type EmbeddingProvider,
  type ExtractionReport,
  type HealthReport,
  type IndexBuildOptions,
  type IndexBuildReport,
  type IndexingDependencies,
  type IndexPreview,
  type IndexStatus,
  type PreviewOptions,
  searchRepository,
  type RetrievalDependencies,
  type SemanticSearchOptions,
  type SemanticSearchReport,
} from './core/index.js';
import { previewRepository, scanAndExtractRepository, type AsyncResult } from './core/index.js';

export interface SemanticCodeService {
  health(): Promise<HealthReport>;
  previewIndex(options?: PreviewOptions): Promise<IndexPreview>;
  extractIndex(options?: PreviewOptions): AsyncResult<ExtractionReport>;
  buildIndex(options?: IndexBuildOptions): AsyncResult<IndexBuildReport>;
  indexStatus(): AsyncResult<IndexStatus>;
  search(query: string, options?: SemanticSearchOptions): AsyncResult<SemanticSearchReport>;
  embeddingTest(text?: string, signal?: AbortSignal): Promise<{ dimensions: number }>;
  close(): Promise<void>;
}

export function createSemanticCodeService(
  config: RuntimeConfig,
  provider: EmbeddingProvider = new OpenAICompatibleEmbeddingProvider(config.embedding),
  indexingDependencies: IndexingDependencies = {},
  retrievalDependencies: RetrievalDependencies = {},
): SemanticCodeService {
  const configuredProfile = createEmbeddingInputProfile(config.embedding.profile);
  if (!configuredProfile.ok) throw configuredProfile.error;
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
    buildIndex: (options) =>
      buildRepositoryIndex(config, provider, options, resolvedIndexingDependencies),
    indexStatus: () => getRepositoryIndexStatus(config.databasePath),
    search: (query, options) =>
      searchRepository(config, provider, query, options, resolvedRetrievalDependencies),
    embeddingTest: async (text = 'semantic-code-mcp connectivity test', signal) => {
      const prepared = await prepareEmbeddingInputs(embeddingProfile, [text], 'diagnostic');
      if (!prepared.ok) throw prepared.error;
      const [vector] = await provider.embed([...prepared.value], signal);
      if (!vector) throw new Error('Embedding provider returned no vector');
      return { dimensions: vector.length };
    },
    close: () => Promise.resolve(),
  };
}
