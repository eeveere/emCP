import { asError, err, ok, type Result } from '../result/index.js';
import { InvalidSemanticSearchOptionsError, InvalidSemanticVectorError } from './errors.js';
import type { VectorSearchCandidate, VectorSearchEngine, VectorSearchMatch } from './types.js';

function squaredMagnitude(vector: readonly number[]): number {
  let magnitude = 0;
  for (const value of vector) magnitude += value * value;
  return magnitude;
}

function validateVector(
  vector: readonly number[],
  expectedDimensions: number,
  label: string,
): Result<void> {
  if (vector.length !== expectedDimensions) {
    return err(
      new InvalidSemanticVectorError(`${label} dimensions do not match`, {
        actualDimensions: vector.length,
        expectedDimensions,
      }),
    );
  }
  if (vector.length === 0 || vector.some((value) => !Number.isFinite(value))) {
    return err(new InvalidSemanticVectorError(`${label} must contain finite values`));
  }
  return ok(undefined);
}

export class ExactCosineVectorSearch implements VectorSearchEngine {
  public search(
    queryVector: readonly number[],
    candidates: readonly VectorSearchCandidate[],
    limit: number,
  ): Result<readonly VectorSearchMatch[]> {
    try {
      return this.searchValidated(queryVector, candidates, limit);
    } catch (error) {
      return err(asError(error));
    }
  }

  private searchValidated(
    queryVector: readonly number[],
    candidates: readonly VectorSearchCandidate[],
    limit: number,
  ): Result<readonly VectorSearchMatch[]> {
    if (!Number.isSafeInteger(limit) || limit <= 0) {
      return err(new InvalidSemanticSearchOptionsError('Vector search limit must be positive'));
    }
    const queryValidation = validateVector(queryVector, queryVector.length, 'Query vector');
    if (!queryValidation.ok) return queryValidation;
    const queryMagnitude = squaredMagnitude(queryVector);
    if (queryMagnitude === 0 || !Number.isFinite(queryMagnitude)) {
      return err(
        new InvalidSemanticVectorError('Query vector must have a finite non-zero magnitude'),
      );
    }

    const keys = new Set<number>();
    const matches: VectorSearchMatch[] = [];
    for (const candidate of candidates) {
      if (!Number.isSafeInteger(candidate.key) || candidate.key < 0 || keys.has(candidate.key)) {
        return err(
          new InvalidSemanticVectorError('Vector candidates must have unique non-negative keys'),
        );
      }
      keys.add(candidate.key);
      const validation = validateVector(
        candidate.vector,
        queryVector.length,
        `Candidate vector ${candidate.key}`,
      );
      if (!validation.ok) return validation;

      let dotProduct = 0;
      for (let index = 0; index < queryVector.length; index += 1) {
        dotProduct += (queryVector[index] ?? 0) * (candidate.vector[index] ?? 0);
      }
      const candidateMagnitude = squaredMagnitude(candidate.vector);
      if (!Number.isFinite(candidateMagnitude) || !Number.isFinite(dotProduct)) {
        return err(
          new InvalidSemanticVectorError(`Candidate vector ${candidate.key} cannot be scored`),
        );
      }
      const rawScore =
        candidateMagnitude === 0 ? 0 : dotProduct / Math.sqrt(queryMagnitude * candidateMagnitude);
      if (!Number.isFinite(rawScore)) {
        return err(
          new InvalidSemanticVectorError(`Candidate vector ${candidate.key} cannot be scored`),
        );
      }
      const score = Math.max(-1, Math.min(1, rawScore));
      matches.push({ key: candidate.key, score });
    }

    matches.sort((left, right) => right.score - left.score || left.key - right.key);
    return ok(matches.slice(0, limit));
  }
}
