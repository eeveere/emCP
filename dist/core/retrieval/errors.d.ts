import { ApplicationError } from '../result/index.js';
export declare class SemanticRetrievalError extends ApplicationError {
    constructor(message: string, code: string, details?: Record<string, number | string>, options?: ErrorOptions);
}
export declare class IndexNotReadyError extends SemanticRetrievalError {
    constructor(state: string);
}
export declare class InvalidSemanticQueryError extends SemanticRetrievalError {
    constructor(message: string);
}
export declare class InvalidSemanticSearchOptionsError extends SemanticRetrievalError {
    constructor(message: string, details?: Record<string, number | string>);
}
export declare class RetrievalIdentityMismatchError extends SemanticRetrievalError {
    constructor(details?: Record<string, number | string>);
}
export declare class InvalidSemanticVectorError extends SemanticRetrievalError {
    constructor(message: string, details?: Record<string, number | string>);
}
export declare class RetrievalStorageError extends SemanticRetrievalError {
    constructor(message: string, details?: Record<string, number | string>, options?: ErrorOptions);
}
export declare class InvalidRetrievalEvaluationError extends SemanticRetrievalError {
    constructor(message: string, details?: Record<string, number | string>);
}
//# sourceMappingURL=errors.d.ts.map