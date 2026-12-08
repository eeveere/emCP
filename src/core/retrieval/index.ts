export {
  IndexNotReadyError,
  InvalidRetrievalEvaluationError,
  InvalidSemanticQueryError,
  InvalidSemanticSearchOptionsError,
  InvalidSemanticVectorError,
  RetrievalIdentityMismatchError,
  RetrievalStorageError,
  SemanticRetrievalError,
} from './errors.js';
export { ExactCosineVectorSearch } from './cosine.js';
export { evaluateRetrievalRankings } from './evaluation.js';
export { ReciprocalRankFusion } from './fusion.js';
export { buildLexicalMatchExpression, SQLiteFts5LexicalSearch } from './lexical.js';
export { searchRepository } from './search.js';
export { readActiveGenerationChunks } from './sqlite-reader.js';
export {
  MAXIMUM_LEXICAL_QUERY_TERMS,
  MAXIMUM_SEMANTIC_PATH_FILTERS,
  MAXIMUM_SEMANTIC_QUERY_LENGTH,
  RECIPROCAL_RANK_FUSION_CONSTANT,
} from './types.js';
export type {
  HybridFusionCandidate,
  HybridFusionEngine,
  HybridFusionMatch,
  LexicalSearchEngine,
  LexicalSearchMatch,
  LexicalSearchRequest,
  ReadSemanticChunks,
  RetrievalDependencies,
  RetrievalEvaluationCase,
  RetrievalEvaluationCaseReport,
  RetrievalEvaluationMetrics,
  RetrievalEvaluationReport,
  SearchRepository,
  SemanticSearchOptions,
  SemanticSearchReport,
  SemanticSearchResult,
  StoredSemanticChunk,
  VectorSearchCandidate,
  VectorSearchEngine,
  VectorSearchMatch,
  VectorValues,
} from './types.js';
