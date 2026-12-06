export declare class EmbeddingError extends Error {
    readonly code: 'aborted' | 'authentication' | 'batch-capacity' | 'configuration' | 'http' | 'input-too-large' | 'malformed-response' | 'timeout' | 'unreachable';
    readonly details?: Readonly<Record<string, number | string>> | undefined;
    constructor(message: string, code: 'aborted' | 'authentication' | 'batch-capacity' | 'configuration' | 'http' | 'input-too-large' | 'malformed-response' | 'timeout' | 'unreachable', options?: ErrorOptions, details?: Readonly<Record<string, number | string>> | undefined);
}
//# sourceMappingURL=errors.d.ts.map