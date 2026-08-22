import type { RuntimeConfig } from '../config/index.js';
import {
  createEmbeddingInputProfile,
  EmbeddingError,
  prepareEmbeddingInputs,
  validateEmbeddingProfileIdentity,
  type EmbeddingIdentity,
  type EmbeddingInputProfile,
  type EmbeddingProfileIdentity,
  type EmbeddingProvider,
  type EmbeddingProviderDiagnostics,
} from './embedding/index.js';
import { readIndexStatus, type IndexStatus } from './indexing/index.js';
import { snapshotEmbeddingProviderDiagnostics } from './embedding/diagnostics.js';
import { sanitizeError } from './result/index.js';
import { SERVER_VERSION } from './version.js';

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
  index: IndexStatus & { error?: string };
}

export async function checkHealth(
  config: RuntimeConfig,
  provider: EmbeddingProvider,
  profile?: EmbeddingInputProfile,
): Promise<HealthReport> {
  const status = readIndexStatus(config.databasePath);
  const index = status.ok
    ? status.value
    : {
        databasePath: config.databasePath,
        state: 'failed' as const,
        error: sanitizeError(status.error).message,
      };
  const configuredProfile = profile
    ? { ok: true as const, value: profile }
    : createEmbeddingInputProfile(config.embedding.profile);
  if (!configuredProfile.ok) throw configuredProfile.error;
  const embeddingProfile = configuredProfile.value;
  const profileIdentity = validateEmbeddingProfileIdentity(embeddingProfile.identity);
  if (!profileIdentity.ok) throw profileIdentity.error;
  const diagnostics = (): EmbeddingProviderDiagnostics | undefined =>
    snapshotEmbeddingProviderDiagnostics(provider);
  const common = {
    configuredModel: config.embedding.model,
    endpoint: config.embedding.baseUrl,
    profile: profileIdentity.value,
    configuredBatchSize: config.embedding.batchSize,
    effectiveBatchSize: Math.min(
      config.embedding.batchSize,
      config.embedding.maximumBatchInputs ?? config.embedding.batchSize,
    ),
    ...(config.embedding.maximumBatchInputs === undefined
      ? {}
      : { maximumBatchInputs: config.embedding.maximumBatchInputs }),
    ...(config.embedding.maximumInputTokens === undefined
      ? {}
      : { maximumInputTokens: config.embedding.maximumInputTokens }),
    adaptiveBatching: config.embedding.adaptiveBatching,
  };
  try {
    const diagnostic = await prepareEmbeddingInputs(
      embeddingProfile,
      ['semantic-code-mcp health probe'],
      'diagnostic',
    );
    if (!diagnostic.ok) throw diagnostic.error;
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
  } catch (error) {
    const providerDiagnostics = diagnostics();
    return {
      serverVersion: SERVER_VERSION,
      repositoryRoot: config.root,
      databasePath: config.databasePath,
      embedding: {
        reachable: false,
        ...common,
        error:
          error instanceof EmbeddingError
            ? error.message
            : 'Embedding provider health check failed',
        ...(providerDiagnostics ? { diagnostics: providerDiagnostics } : {}),
      },
      index,
    };
  }
}
