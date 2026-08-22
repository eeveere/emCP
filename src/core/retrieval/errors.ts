import { ApplicationError } from '../result/index.js';

export class SemanticRetrievalError extends ApplicationError {
  public constructor(
    message: string,
    code: string,
    details?: Record<string, number | string>,
    options?: ErrorOptions,
  ) {
    super(message, code, details, options);
    this.name = 'SemanticRetrievalError';
  }
}

export class IndexNotReadyError extends SemanticRetrievalError {
  public constructor(state: string) {
    super(
      'No active index generation is available; build the index before searching',
      'retrieval.index_not_ready',
      {
        state,
      },
    );
    this.name = 'IndexNotReadyError';
  }
}

export class InvalidSemanticQueryError extends SemanticRetrievalError {
  public constructor(message: string) {
    super(message, 'retrieval.invalid_query');
    this.name = 'InvalidSemanticQueryError';
  }
}

export class InvalidSemanticSearchOptionsError extends SemanticRetrievalError {
  public constructor(message: string, details?: Record<string, number | string>) {
    super(message, 'retrieval.invalid_options', details);
    this.name = 'InvalidSemanticSearchOptionsError';
  }
}

export class RetrievalIdentityMismatchError extends SemanticRetrievalError {
  public constructor(details?: Record<string, number | string>) {
    super(
      'The active index identity does not match the configured embedding provider; rebuild the index before searching',
      'retrieval.identity_mismatch',
      details,
    );
    this.name = 'RetrievalIdentityMismatchError';
  }
}

export class InvalidSemanticVectorError extends SemanticRetrievalError {
  public constructor(message: string, details?: Record<string, number | string>) {
    super(message, 'retrieval.invalid_vector', details);
    this.name = 'InvalidSemanticVectorError';
  }
}

export class RetrievalStorageError extends SemanticRetrievalError {
  public constructor(
    message: string,
    details?: Record<string, number | string>,
    options?: ErrorOptions,
  ) {
    super(message, 'retrieval.storage', details, options);
    this.name = 'RetrievalStorageError';
  }
}

export class InvalidRetrievalEvaluationError extends SemanticRetrievalError {
  public constructor(message: string, details?: Record<string, number | string>) {
    super(message, 'retrieval.invalid_evaluation', details);
    this.name = 'InvalidRetrievalEvaluationError';
  }
}
