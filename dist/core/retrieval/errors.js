import { ApplicationError } from '../result/index.js';
export class SemanticRetrievalError extends ApplicationError {
    constructor(message, code, details, options) {
        super(message, code, details, options);
        this.name = 'SemanticRetrievalError';
    }
}
export class IndexNotReadyError extends SemanticRetrievalError {
    constructor(state) {
        super('No active index generation is available; build the index before searching', 'retrieval.index_not_ready', {
            state,
        });
        this.name = 'IndexNotReadyError';
    }
}
export class InvalidSemanticQueryError extends SemanticRetrievalError {
    constructor(message) {
        super(message, 'retrieval.invalid_query');
        this.name = 'InvalidSemanticQueryError';
    }
}
export class InvalidSemanticSearchOptionsError extends SemanticRetrievalError {
    constructor(message, details) {
        super(message, 'retrieval.invalid_options', details);
        this.name = 'InvalidSemanticSearchOptionsError';
    }
}
export class RetrievalIdentityMismatchError extends SemanticRetrievalError {
    constructor(details) {
        super('The active index identity does not match the configured embedding provider; rebuild the index before searching', 'retrieval.identity_mismatch', details);
        this.name = 'RetrievalIdentityMismatchError';
    }
}
export class InvalidSemanticVectorError extends SemanticRetrievalError {
    constructor(message, details) {
        super(message, 'retrieval.invalid_vector', details);
        this.name = 'InvalidSemanticVectorError';
    }
}
export class RetrievalStorageError extends SemanticRetrievalError {
    constructor(message, details, options) {
        super(message, 'retrieval.storage', details, options);
        this.name = 'RetrievalStorageError';
    }
}
export class InvalidRetrievalEvaluationError extends SemanticRetrievalError {
    constructor(message, details) {
        super(message, 'retrieval.invalid_evaluation', details);
        this.name = 'InvalidRetrievalEvaluationError';
    }
}
//# sourceMappingURL=errors.js.map