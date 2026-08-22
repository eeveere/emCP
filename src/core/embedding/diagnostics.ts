import type {
  EmbeddingOperationSummary,
  EmbeddingProfileIdentity,
  EmbeddingProvider,
  EmbeddingProviderDiagnostics,
} from './types.js';

export interface EmbeddingOperationSettings {
  batchSize: number;
  maximumBatchInputs?: number | undefined;
  maximumInputTokens?: number | undefined;
  adaptiveBatching: boolean;
}

export function snapshotEmbeddingProviderDiagnostics(
  provider: EmbeddingProvider,
): EmbeddingProviderDiagnostics | undefined {
  try {
    const diagnostics = provider.diagnostics?.();
    if (
      !diagnostics ||
      !Number.isSafeInteger(diagnostics.configuredBatchSize) ||
      diagnostics.configuredBatchSize <= 0 ||
      !Number.isSafeInteger(diagnostics.effectiveBatchSize) ||
      diagnostics.effectiveBatchSize <= 0 ||
      typeof diagnostics.adaptiveBatching !== 'boolean' ||
      !Number.isSafeInteger(diagnostics.totalAdaptiveSplitCount) ||
      diagnostics.totalAdaptiveSplitCount < 0 ||
      !Number.isSafeInteger(diagnostics.lastAdaptiveSplitCount) ||
      diagnostics.lastAdaptiveSplitCount < 0 ||
      !Array.isArray(diagnostics.lastSuccessfulBatchSizes)
    ) {
      return undefined;
    }
    const lastSuccessfulBatchSizes: number[] = [];
    for (
      let index = 0;
      index < Math.min(diagnostics.lastSuccessfulBatchSizes.length, 256);
      index += 1
    ) {
      const size: unknown = diagnostics.lastSuccessfulBatchSizes[index];
      if (typeof size !== 'number' || !Number.isSafeInteger(size) || size <= 0) return undefined;
      lastSuccessfulBatchSizes.push(size);
    }
    return Object.freeze({
      configuredBatchSize: diagnostics.configuredBatchSize,
      effectiveBatchSize: diagnostics.effectiveBatchSize,
      adaptiveBatching: diagnostics.adaptiveBatching,
      totalAdaptiveSplitCount: diagnostics.totalAdaptiveSplitCount,
      lastAdaptiveSplitCount: diagnostics.lastAdaptiveSplitCount,
      lastSuccessfulBatchSizes: Object.freeze(lastSuccessfulBatchSizes),
    });
  } catch {
    return undefined;
  }
}

export class EmbeddingOperationDiagnosticsCollector {
  private adaptiveSplitCount = 0;
  private readonly successfulBatchSizes: number[] = [];

  public constructor(
    profileIdentity: EmbeddingProfileIdentity,
    private readonly settings: EmbeddingOperationSettings,
  ) {
    this.profileIdentity = Object.freeze({ ...profileIdentity });
  }

  private readonly profileIdentity: EmbeddingProfileIdentity;

  public capture(provider: EmbeddingProvider): void {
    const diagnostics = snapshotEmbeddingProviderDiagnostics(provider);
    if (!diagnostics) return;
    this.adaptiveSplitCount = Math.min(
      Number.MAX_SAFE_INTEGER,
      this.adaptiveSplitCount + diagnostics.lastAdaptiveSplitCount,
    );
    for (const size of diagnostics.lastSuccessfulBatchSizes.slice(0, 256)) {
      if (this.successfulBatchSizes.length >= 256) break;
      if (Number.isSafeInteger(size) && size > 0) this.successfulBatchSizes.push(size);
    }
  }

  public summary(): EmbeddingOperationSummary {
    return Object.freeze({
      profile: this.profileIdentity,
      configuredBatchSize: this.settings.batchSize,
      effectiveBatchSize: Math.min(
        this.settings.batchSize,
        this.settings.maximumBatchInputs ?? this.settings.batchSize,
      ),
      ...(this.settings.maximumBatchInputs === undefined
        ? {}
        : { maximumBatchInputs: this.settings.maximumBatchInputs }),
      ...(this.settings.maximumInputTokens === undefined
        ? {}
        : { maximumInputTokens: this.settings.maximumInputTokens }),
      adaptiveBatching: this.settings.adaptiveBatching,
      adaptiveSplitCount: this.adaptiveSplitCount,
      successfulBatchSizes: Object.freeze([...this.successfulBatchSizes]),
    });
  }
}
