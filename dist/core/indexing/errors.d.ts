import { ApplicationError } from '../result/index.js';
export declare class IndexingError extends ApplicationError {
    constructor(message: string, code: string, details?: Record<string, number | string>, options?: ErrorOptions);
}
export declare class IndexStorageError extends IndexingError {
    constructor(message: string, details?: Record<string, number | string>, options?: ErrorOptions);
}
export declare class IndexIdentityMismatchError extends IndexingError {
    constructor();
}
export declare class IndexBusyError extends IndexingError {
    constructor(ownerPid?: number);
}
export declare class IndexGenerationChangedError extends IndexingError {
    constructor();
}
export declare class InvalidVectorError extends IndexingError {
    constructor(message: string, details?: Record<string, number | string>);
}
export declare class InvalidIndexIdentityError extends IndexingError {
    constructor(message: string);
}
export declare class UnsupportedIndexSchemaError extends IndexingError {
    constructor(foundVersion: number, supportedVersion: number);
}
export declare class UnrecognizedIndexDatabaseError extends IndexingError {
    constructor();
}
//# sourceMappingURL=errors.d.ts.map