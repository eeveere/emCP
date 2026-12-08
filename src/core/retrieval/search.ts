import { realpath } from 'node:fs/promises';
import path from 'node:path';
import type { RuntimeConfig } from '../../config/index.js';
import {
  createEmbeddingInputProfile,
  embeddingProfilesEqual,
  prepareEmbeddingInputs,
  validateEmbeddingProfileIdentity,
  type EmbeddingEndpointDescription,
  type EmbeddingIdentity,
  type EmbeddingProvider,
} from '../embedding/index.js';
import { EmbeddingOperationDiagnosticsCollector } from '../embedding/diagnostics.js';
import { readIndexStatus, type IndexIdentity } from '../indexing/index.js';
import { asError, err, ok, type AsyncResult } from '../result/index.js';
import { normalizeRepositoryPath } from '../scanning/index.js';
import {
  IndexNotReadyError,
  InvalidSemanticQueryError,
  InvalidSemanticSearchOptionsError,
  InvalidSemanticVectorError,
  RetrievalIdentityMismatchError,
} from './errors.js';
import { ExactCosineVectorSearch } from './cosine.js';
import { ReciprocalRankFusion } from './fusion.js';
import { SQLiteFts5LexicalSearch } from './lexical.js';
import { readActiveGenerationChunks } from './sqlite-reader.js';
import {
  MAXIMUM_SEMANTIC_PATH_FILTERS,
  MAXIMUM_SEMANTIC_QUERY_LENGTH,
  type HybridFusionCandidate,
  type HybridFusionMatch,
  type LexicalSearchMatch,
  type RetrievalDependencies,
  type SemanticSearchOptions,
  type SemanticSearchReport,
  type StoredSemanticChunk,
  type VectorSearchMatch,
} from './types.js';

function validateQuery(query: string): string {
  if (typeof query !== 'string') {
    throw new InvalidSemanticQueryError('Semantic search query must be text');
  }
  const normalized = query.trim();
  if (normalized === '')
    throw new InvalidSemanticQueryError('Semantic search query must not be empty');
  if (normalized.length > MAXIMUM_SEMANTIC_QUERY_LENGTH) {
    throw new InvalidSemanticQueryError(
      `Semantic search query must not exceed ${MAXIMUM_SEMANTIC_QUERY_LENGTH} characters`,
    );
  }
  return normalized;
}

function validateLimit(config: RuntimeConfig, limit: number | undefined): number {
  const resolved = limit ?? config.repository.search.defaultResults;
  if (!Number.isSafeInteger(resolved) || resolved <= 0) {
    throw new InvalidSemanticSearchOptionsError('Semantic search limit must be a positive integer');
  }
  if (resolved > config.repository.search.maximumResults) {
    throw new InvalidSemanticSearchOptionsError(
      `Semantic search limit must not exceed ${config.repository.search.maximumResults}`,
      { limit: resolved, maximumResults: config.repository.search.maximumResults },
    );
  }
  return resolved;
}

function validatePaths(paths: readonly string[] | undefined): readonly string[] {
  if (!paths) return [];
  if (paths.length > MAXIMUM_SEMANTIC_PATH_FILTERS) {
    throw new InvalidSemanticSearchOptionsError(
      `Semantic search accepts at most ${MAXIMUM_SEMANTIC_PATH_FILTERS} path filters`,
    );
  }
  const normalized = new Set<string>();
  for (const candidate of paths) {
    if (typeof candidate !== 'string' || candidate.length > 1_024) {
      throw new InvalidSemanticSearchOptionsError(
        'Semantic search paths must not exceed 1024 characters',
      );
    }
    normalized.add(normalizeRepositoryPath(candidate));
  }
  return [...normalized];
}

function matchesPath(pathname: string, filters: readonly string[]): boolean {
  return (
    filters.length === 0 ||
    filters.some(
      (filter) => filter === '' || pathname === filter || pathname.startsWith(`${filter}/`),
    )
  );
}

function normalizedEndpoint(value: string): string | undefined {
  try {
    const endpoint = new URL(value);
    if (
      !['http:', 'https:'].includes(endpoint.protocol) ||
      endpoint.username ||
      endpoint.password
    ) {
      return undefined;
    }
    return endpoint.toString().replace(/\/$/, '');
  } catch {
    return undefined;
  }
}

function endpointDescriptionMatches(
  active: IndexIdentity,
  current: EmbeddingEndpointDescription,
): boolean {
  return (
    active.provider === current.provider.trim() &&
    active.baseUrl === normalizedEndpoint(current.baseUrl) &&
    active.model === current.model.trim()
  );
}

function embeddingIdentityMatches(active: IndexIdentity, current: EmbeddingIdentity): boolean {
  return endpointDescriptionMatches(active, current) && active.dimensions === current.dimensions;
}

function comparableRoot(root: string): string {
  const resolved = path.resolve(root);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function validateSemanticMatches(
  matches: readonly VectorSearchMatch[],
  chunksBySequence: ReadonlyMap<number, StoredSemanticChunk>,
  maximumMatches: number,
): readonly VectorSearchMatch[] {
  const inputMatches: unknown = matches;
  if (!Array.isArray(inputMatches)) {
    throw new InvalidSemanticVectorError('Vector search did not return a match list');
  }
  if (matches.length > maximumMatches) {
    throw new InvalidSemanticVectorError('Vector search returned too many matches');
  }
  const seen = new Set<number>();
  for (const match of matches) {
    if (
      !Number.isSafeInteger(match.key) ||
      !chunksBySequence.has(match.key) ||
      seen.has(match.key) ||
      !Number.isFinite(match.score) ||
      match.score < -1 ||
      match.score > 1
    ) {
      throw new InvalidSemanticVectorError('Vector search returned an invalid match');
    }
    seen.add(match.key);
  }
  return [...matches].sort((left, right) => right.score - left.score || left.key - right.key);
}

function validateLexicalMatches(
  matches: readonly LexicalSearchMatch[],
  chunksBySequence: ReadonlyMap<number, StoredSemanticChunk>,
  maximumMatches: number,
): readonly LexicalSearchMatch[] {
  const inputMatches: unknown = matches;
  if (!Array.isArray(inputMatches)) {
    throw new InvalidSemanticVectorError('Lexical search did not return a match list');
  }
  if (matches.length > maximumMatches) {
    throw new InvalidSemanticVectorError('Lexical search returned too many matches');
  }
  const seen = new Set<number>();
  for (const match of matches) {
    if (
      !Number.isSafeInteger(match.key) ||
      !chunksBySequence.has(match.key) ||
      seen.has(match.key) ||
      !Number.isFinite(match.score)
    ) {
      throw new InvalidSemanticVectorError('Lexical search returned an invalid match');
    }
    seen.add(match.key);
  }
  return [...matches].sort((left, right) => right.score - left.score || left.key - right.key);
}

function createFusionCandidates(
  semanticMatches: readonly VectorSearchMatch[],
  lexicalMatches: readonly LexicalSearchMatch[],
): readonly HybridFusionCandidate[] {
  const candidates = new Map<number, HybridFusionCandidate>();
  semanticMatches.forEach((match, index) => {
    candidates.set(match.key, {
      key: match.key,
      semanticRank: index + 1,
      semanticScore: match.score,
    });
  });
  lexicalMatches.forEach((match, index) => {
    const current = candidates.get(match.key);
    candidates.set(match.key, {
      ...(current ?? { key: match.key }),
      lexicalRank: index + 1,
      lexicalScore: match.score,
    });
  });
  return [...candidates.values()];
}

function validateFusionMatches(
  matches: readonly HybridFusionMatch[],
  chunksBySequence: ReadonlyMap<number, StoredSemanticChunk>,
  maximumMatches: number,
): readonly HybridFusionMatch[] {
  const inputMatches: unknown = matches;
  if (!Array.isArray(inputMatches)) {
    throw new InvalidSemanticVectorError('Hybrid fusion did not return a match list');
  }
  if (matches.length > maximumMatches) {
    throw new InvalidSemanticVectorError('Hybrid fusion returned too many matches');
  }
  const seen = new Set<number>();
  for (const match of matches) {
    const validRank = (rank: number | undefined): boolean =>
      rank === undefined || (Number.isSafeInteger(rank) && rank > 0);
    if (
      !Number.isSafeInteger(match.key) ||
      !chunksBySequence.has(match.key) ||
      seen.has(match.key) ||
      !Number.isFinite(match.score) ||
      match.score < 0 ||
      match.score > 1 ||
      !validRank(match.semanticRank) ||
      !validRank(match.lexicalRank) ||
      (match.semanticScore !== undefined && !Number.isFinite(match.semanticScore)) ||
      (match.lexicalScore !== undefined && !Number.isFinite(match.lexicalScore))
    ) {
      throw new InvalidSemanticVectorError('Hybrid fusion returned an invalid match');
    }
    seen.add(match.key);
  }
  return [...matches].sort((left, right) => right.score - left.score || left.key - right.key);
}

export async function searchRepository(
  config: RuntimeConfig,
  provider: EmbeddingProvider,
  query: string,
  options: SemanticSearchOptions = {},
  dependencies: RetrievalDependencies = {},
): AsyncResult<SemanticSearchReport> {
  try {
    const normalizedQuery = validateQuery(query);
    const configuredProfile = dependencies.embeddingProfile
      ? ok(dependencies.embeddingProfile)
      : createEmbeddingInputProfile(config.embedding.profile);
    if (!configuredProfile.ok) return configuredProfile;
    const embeddingProfile = configuredProfile.value;
    const profileIdentity = validateEmbeddingProfileIdentity(embeddingProfile.identity);
    if (!profileIdentity.ok) return profileIdentity;
    const embeddingDiagnostics = new EmbeddingOperationDiagnosticsCollector(
      profileIdentity.value,
      config.embedding,
    );
    const limit = validateLimit(config, options.limit);
    const pathFilters = validatePaths(options.paths);
    options.signal?.throwIfAborted();

    const status = readIndexStatus(config.databasePath);
    if (!status.ok) return status;
    const active = status.value.activeGeneration;
    if (!active) {
      return err(new IndexNotReadyError(status.value.state));
    }

    const canonicalRoot = await (dependencies.canonicalizeRoot ?? realpath)(config.root);
    if (comparableRoot(canonicalRoot) !== comparableRoot(active.identity.repositoryRoot)) {
      return err(
        new RetrievalIdentityMismatchError({
          activeRepositoryRoot: active.identity.repositoryRoot,
          configuredRepositoryRoot: canonicalRoot,
        }),
      );
    }
    if (!embeddingProfilesEqual(active.identity.embeddingProfile, profileIdentity.value)) {
      return err(
        new RetrievalIdentityMismatchError({
          activeProfile: active.identity.embeddingProfile?.id ?? 'generic',
          configuredProfile: profileIdentity.value.id,
        }),
      );
    }

    const loaded = (dependencies.readChunks ?? readActiveGenerationChunks)(
      config.databasePath,
      active.id,
      active.identity.dimensions,
    );
    if (!loaded.ok) return loaded;
    const chunks = loaded.value.filter((chunk) => matchesPath(chunk.path, pathFilters));
    if (chunks.length === 0) {
      return ok({
        databasePath: config.databasePath,
        generationId: active.id,
        model: active.identity.model,
        dimensions: active.identity.dimensions,
        searchedChunkCount: 0,
        resultCount: 0,
        results: [],
        strategy: 'hybrid',
        semanticCandidateCount: 0,
        lexicalCandidateCount: 0,
        fusedCandidateCount: 0,
        embedding: embeddingDiagnostics.summary(),
      });
    }

    const chunksBySequence = new Map(chunks.map((chunk) => [chunk.sequence, chunk]));
    if (chunksBySequence.size !== chunks.length) {
      return err(new InvalidSemanticVectorError('Stored chunks contain duplicate sequence keys'));
    }
    const lexicalRankingLimit = Math.min(
      chunks.length,
      Math.max(limit, config.repository.search.lexicalCandidates),
    );
    const lexicalRanked = (dependencies.lexicalSearch ?? new SQLiteFts5LexicalSearch()).search({
      databasePath: config.databasePath,
      generationId: active.id,
      query: normalizedQuery,
      paths: pathFilters,
      limit: lexicalRankingLimit,
    });
    if (!lexicalRanked.ok) return lexicalRanked;
    const lexicalMatches = validateLexicalMatches(
      lexicalRanked.value,
      chunksBySequence,
      lexicalRankingLimit,
    );

    options.signal?.throwIfAborted();
    // A provider that can describe itself is checked locally; its dimensions are verified from
    // the query vector below. Others still embed a dimension probe before the query.
    const description = provider.describe?.();
    if (description) {
      if (!endpointDescriptionMatches(active.identity, description)) {
        return err(
          new RetrievalIdentityMismatchError({
            activeProvider: active.identity.provider,
            activeBaseUrl: active.identity.baseUrl,
            activeModel: active.identity.model,
            configuredProvider: description.provider,
            configuredBaseUrl: description.baseUrl,
            configuredModel: description.model,
          }),
        );
      }
    } else {
      const diagnostic = await prepareEmbeddingInputs(
        embeddingProfile,
        ['semantic-code-mcp dimension probe'],
        'diagnostic',
      );
      if (!diagnostic.ok) return diagnostic;
      const currentIdentity = await provider.identify(options.signal, diagnostic.value[0]);
      embeddingDiagnostics.capture(provider);
      options.signal?.throwIfAborted();
      if (!embeddingIdentityMatches(active.identity, currentIdentity)) {
        return err(
          new RetrievalIdentityMismatchError({
            activeModel: active.identity.model,
            activeDimensions: active.identity.dimensions,
            configuredModel: currentIdentity.model,
            configuredDimensions: currentIdentity.dimensions,
          }),
        );
      }
    }

    const preparedQuery = await prepareEmbeddingInputs(
      embeddingProfile,
      [normalizedQuery],
      'query',
    );
    if (!preparedQuery.ok) return preparedQuery;
    const queryVectors = await provider.embed([...preparedQuery.value], options.signal);
    embeddingDiagnostics.capture(provider);
    options.signal?.throwIfAborted();
    const queryVector = queryVectors[0];
    if (queryVectors.length !== 1 || !queryVector) {
      return err(
        new InvalidSemanticVectorError('Embedding provider did not return one query vector'),
      );
    }
    if (queryVector.length !== active.identity.dimensions) {
      return err(
        new RetrievalIdentityMismatchError({
          activeModel: active.identity.model,
          activeDimensions: active.identity.dimensions,
          configuredModel: description?.model ?? active.identity.model,
          configuredDimensions: queryVector.length,
        }),
      );
    }
    if (queryVector.some((value) => !Number.isFinite(value))) {
      return err(new InvalidSemanticVectorError('Query vector contains non-finite values'));
    }
    if (queryVector.every((value) => value === 0)) {
      return err(new InvalidSemanticVectorError('Query vector must not be a zero vector'));
    }

    const semanticRankingLimit = Math.min(
      chunks.length,
      Math.max(limit, config.repository.search.semanticCandidates),
    );
    const ranked = (dependencies.vectorSearch ?? new ExactCosineVectorSearch()).search(
      queryVector,
      chunks.map((chunk) => ({ key: chunk.sequence, vector: chunk.vector })),
      semanticRankingLimit,
    );
    if (!ranked.ok) return ranked;
    const semanticMatches = validateSemanticMatches(
      ranked.value,
      chunksBySequence,
      semanticRankingLimit,
    );
    const fusionCandidates = createFusionCandidates(semanticMatches, lexicalMatches);
    const fused = (dependencies.fusion ?? new ReciprocalRankFusion()).fuse(fusionCandidates, limit);
    if (!fused.ok) return fused;
    const matches = validateFusionMatches(fused.value, chunksBySequence, limit);
    const results = matches.map((match) => {
      const chunk = chunksBySequence.get(match.key);
      if (!chunk) throw new InvalidSemanticVectorError('Hybrid match has no stored chunk');
      return {
        id: chunk.id,
        ordinal: chunk.ordinal,
        score: match.score,
        path: chunk.path,
        language: chunk.language,
        startLine: chunk.startLine,
        endLine: chunk.endLine,
        tokenCount: chunk.tokenCount,
        content: chunk.content,
        ...(match.semanticScore === undefined
          ? {}
          : { semanticScore: match.semanticScore, semanticRank: match.semanticRank }),
        ...(match.lexicalScore === undefined
          ? {}
          : { lexicalScore: match.lexicalScore, lexicalRank: match.lexicalRank }),
      };
    });
    return ok({
      databasePath: config.databasePath,
      generationId: active.id,
      model: active.identity.model,
      dimensions: active.identity.dimensions,
      searchedChunkCount: chunks.length,
      resultCount: results.length,
      results,
      strategy: 'hybrid',
      semanticCandidateCount: semanticMatches.length,
      lexicalCandidateCount: lexicalMatches.length,
      fusedCandidateCount: fusionCandidates.length,
      embedding: embeddingDiagnostics.summary(),
    });
  } catch (error) {
    return err(asError(error));
  }
}
