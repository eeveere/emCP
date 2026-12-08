import type { AsyncResult, Result } from '../result/index.js';
import type { EmbeddingInputProfile, EmbeddingOperationSummary } from '../embedding/index.js';
export declare const MAXIMUM_SEMANTIC_QUERY_LENGTH = 8192;
export declare const MAXIMUM_SEMANTIC_PATH_FILTERS = 50;
export declare const MAXIMUM_LEXICAL_QUERY_TERMS = 64;
export declare const RECIPROCAL_RANK_FUSION_CONSTANT = 60;
export interface SemanticSearchOptions {
    limit?: number;
    paths?: readonly string[];
    signal?: AbortSignal;
}
export interface SemanticSearchResult {
    id: string;
    ordinal: number;
    score: number;
    path: string;
    language: string;
    startLine: number;
    endLine: number;
    tokenCount: number;
    content: string;
    semanticScore?: number;
    lexicalScore?: number;
    semanticRank?: number;
    lexicalRank?: number;
}
export interface SemanticSearchReport {
    databasePath: string;
    generationId: number;
    model: string;
    dimensions: number;
    searchedChunkCount: number;
    resultCount: number;
    results: readonly SemanticSearchResult[];
    strategy?: 'hybrid';
    semanticCandidateCount?: number;
    lexicalCandidateCount?: number;
    fusedCandidateCount?: number;
    embedding?: EmbeddingOperationSummary;
}
/**
 * Vector values as search handles them. Stored vectors are read as Float32Array views over the
 * index blobs; query vectors from a provider are number arrays. Use only indexing, `length`, and
 * iteration so both forms work.
 */
export type VectorValues = readonly number[] | Float32Array;
export interface VectorSearchCandidate {
    key: number;
    vector: VectorValues;
}
export interface VectorSearchMatch {
    key: number;
    score: number;
}
export interface VectorSearchEngine {
    search(queryVector: VectorValues, candidates: readonly VectorSearchCandidate[], limit: number): Result<readonly VectorSearchMatch[]>;
}
export interface LexicalSearchRequest {
    databasePath: string;
    generationId: number;
    query: string;
    paths: readonly string[];
    limit: number;
}
export interface LexicalSearchMatch {
    key: number;
    score: number;
}
export interface LexicalSearchEngine {
    search(request: LexicalSearchRequest): Result<readonly LexicalSearchMatch[]>;
}
export interface HybridFusionCandidate {
    key: number;
    semanticRank?: number;
    semanticScore?: number;
    lexicalRank?: number;
    lexicalScore?: number;
}
export interface HybridFusionMatch extends HybridFusionCandidate {
    score: number;
}
export interface HybridFusionEngine {
    fuse(candidates: readonly HybridFusionCandidate[], limit: number): Result<readonly HybridFusionMatch[]>;
}
export interface StoredSemanticChunk {
    sequence: number;
    id: string;
    ordinal: number;
    path: string;
    language: string;
    startLine: number;
    endLine: number;
    tokenCount: number;
    content: string;
    vector: VectorValues;
}
export type ReadSemanticChunks = (databasePath: string, generationId: number, dimensions: number) => Result<readonly StoredSemanticChunk[]>;
export interface RetrievalDependencies {
    embeddingProfile?: EmbeddingInputProfile;
    vectorSearch?: VectorSearchEngine;
    lexicalSearch?: LexicalSearchEngine;
    fusion?: HybridFusionEngine;
    readChunks?: ReadSemanticChunks;
    canonicalizeRoot?: (root: string) => Promise<string>;
}
export interface RetrievalEvaluationCase {
    id: string;
    query: string;
    relevantIds: readonly string[];
    retrievedIds: readonly string[];
}
export interface RetrievalEvaluationCaseReport {
    id: string;
    query: string;
    relevantCount: number;
    retrievedCount: number;
    relevantRetrievedCount: number;
    hitRate: number;
    precision: number;
    recall: number;
    reciprocalRank: number;
    averagePrecision: number;
    normalizedDiscountedCumulativeGain: number;
}
export interface RetrievalEvaluationMetrics {
    hitRate: number;
    meanPrecision: number;
    meanRecall: number;
    meanReciprocalRank: number;
    meanAveragePrecision: number;
    meanNormalizedDiscountedCumulativeGain: number;
}
export interface RetrievalEvaluationReport {
    cutoff: number;
    caseCount: number;
    cases: readonly RetrievalEvaluationCaseReport[];
    metrics: RetrievalEvaluationMetrics;
}
export type SearchRepository = (query: string, options?: SemanticSearchOptions) => AsyncResult<SemanticSearchReport>;
//# sourceMappingURL=types.d.ts.map