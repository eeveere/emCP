import type { JsonValue, SerializedError } from './types.js';
export interface ErrorSanitizationOptions {
    includeCause?: boolean;
    includeStack?: boolean;
    maximumDepth?: number;
    maximumStringLength?: number;
}
export declare function sanitizeError(error: unknown, options?: ErrorSanitizationOptions): SerializedError;
export declare function sanitizeJsonValue(value: unknown, options?: ErrorSanitizationOptions): JsonValue;
export declare function asError(error: unknown): Error;
export declare class ApplicationError extends Error {
    readonly code: string;
    readonly details?: JsonValue | undefined;
    constructor(message: string, code: string, details?: JsonValue | undefined, options?: ErrorOptions);
    toJSON(): SerializedError;
}
//# sourceMappingURL=errors.d.ts.map