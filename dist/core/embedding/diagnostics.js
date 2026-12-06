export function snapshotEmbeddingProviderDiagnostics(provider) {
    try {
        const diagnostics = provider.diagnostics?.();
        if (!diagnostics ||
            !Number.isSafeInteger(diagnostics.configuredBatchSize) ||
            diagnostics.configuredBatchSize <= 0 ||
            !Number.isSafeInteger(diagnostics.effectiveBatchSize) ||
            diagnostics.effectiveBatchSize <= 0 ||
            typeof diagnostics.adaptiveBatching !== 'boolean' ||
            !Number.isSafeInteger(diagnostics.totalAdaptiveSplitCount) ||
            diagnostics.totalAdaptiveSplitCount < 0 ||
            !Number.isSafeInteger(diagnostics.lastAdaptiveSplitCount) ||
            diagnostics.lastAdaptiveSplitCount < 0 ||
            !Array.isArray(diagnostics.lastSuccessfulBatchSizes)) {
            return undefined;
        }
        const lastSuccessfulBatchSizes = [];
        for (let index = 0; index < Math.min(diagnostics.lastSuccessfulBatchSizes.length, 256); index += 1) {
            const size = diagnostics.lastSuccessfulBatchSizes[index];
            if (typeof size !== 'number' || !Number.isSafeInteger(size) || size <= 0)
                return undefined;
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
    }
    catch {
        return undefined;
    }
}
export class EmbeddingOperationDiagnosticsCollector {
    settings;
    adaptiveSplitCount = 0;
    successfulBatchSizes = [];
    constructor(profileIdentity, settings) {
        this.settings = settings;
        this.profileIdentity = Object.freeze({ ...profileIdentity });
    }
    profileIdentity;
    capture(provider) {
        const diagnostics = snapshotEmbeddingProviderDiagnostics(provider);
        if (!diagnostics)
            return;
        this.adaptiveSplitCount = Math.min(Number.MAX_SAFE_INTEGER, this.adaptiveSplitCount + diagnostics.lastAdaptiveSplitCount);
        for (const size of diagnostics.lastSuccessfulBatchSizes.slice(0, 256)) {
            if (this.successfulBatchSizes.length >= 256)
                break;
            if (Number.isSafeInteger(size) && size > 0)
                this.successfulBatchSizes.push(size);
        }
    }
    summary() {
        return Object.freeze({
            profile: this.profileIdentity,
            configuredBatchSize: this.settings.batchSize,
            effectiveBatchSize: Math.min(this.settings.batchSize, this.settings.maximumBatchInputs ?? this.settings.batchSize),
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
//# sourceMappingURL=diagnostics.js.map