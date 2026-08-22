import { describe, expect, it } from 'vitest';
import {
  ExactCosineVectorSearch,
  InvalidSemanticSearchOptionsError,
  InvalidSemanticVectorError,
} from '../../src/core/index.js';

describe('exact cosine vector search', () => {
  it('ranks by cosine similarity with stable sequence tie-breaking', () => {
    const result = new ExactCosineVectorSearch().search(
      [1, 0],
      [
        { key: 2, vector: [2, 0] },
        { key: 3, vector: [0, 0] },
        { key: 1, vector: [1, 0] },
        { key: 0, vector: [-1, 0] },
      ],
      4,
    );
    expect(result).toEqual({
      ok: true,
      value: [
        { key: 1, score: 1 },
        { key: 2, score: 1 },
        { key: 3, score: 0 },
        { key: 0, score: -1 },
      ],
    });
  });

  it('rejects invalid limits, query vectors, candidates, and dimensions as Results', () => {
    const search = new ExactCosineVectorSearch();
    const invalidLimit = search.search([1], [], 0);
    expect(!invalidLimit.ok && invalidLimit.error).toBeInstanceOf(
      InvalidSemanticSearchOptionsError,
    );

    const zeroQuery = search.search([0, 0], [{ key: 0, vector: [1, 0] }], 1);
    expect(!zeroQuery.ok && zeroQuery.error).toBeInstanceOf(InvalidSemanticVectorError);

    const dimensions = search.search([1, 0], [{ key: 0, vector: [1] }], 1);
    expect(!dimensions.ok && dimensions.error).toBeInstanceOf(InvalidSemanticVectorError);

    const duplicates = search.search(
      [1],
      [
        { key: 0, vector: [1] },
        { key: 0, vector: [1] },
      ],
      2,
    );
    expect(!duplicates.ok && duplicates.error).toBeInstanceOf(InvalidSemanticVectorError);

    const overflow = search.search([Number.MAX_VALUE], [{ key: 0, vector: [1] }], 1);
    expect(!overflow.ok && overflow.error).toBeInstanceOf(InvalidSemanticVectorError);
  });

  it('converts hostile candidate access into an error Result', () => {
    const hostile = new Proxy([1], {
      get() {
        throw new Error('hostile vector');
      },
    });
    const result = new ExactCosineVectorSearch().search([1], [{ key: 0, vector: hostile }], 1);
    expect(result).toEqual({ ok: false, error: new Error('hostile vector') });
  });
});
