import { describe, expect, it } from 'vitest';
import { validateEmbeddingResponse } from '../../src/core/embedding/index.js';

describe('validateEmbeddingResponse', () => {
  it('preserves ordering using response indexes', () => {
    expect(
      validateEmbeddingResponse(
        {
          data: [
            { index: 1, embedding: [3, 4] },
            { index: 0, embedding: [1, 2] },
          ],
        },
        2,
      ),
    ).toEqual([
      [1, 2],
      [3, 4],
    ]);
  });

  it.each([
    { name: 'empty', data: [{ index: 0, embedding: [] }] },
    { name: 'null', data: [{ index: 0, embedding: [null] }] },
    { name: 'NaN', data: [{ index: 0, embedding: [Number.NaN] }] },
    { name: 'infinite', data: [{ index: 0, embedding: [Number.POSITIVE_INFINITY] }] },
  ])('rejects $name vectors', ({ data }) => {
    expect(() => validateEmbeddingResponse({ data }, 1)).toThrow(/empty|finite number/);
  });

  it('rejects inconsistent dimensions and vector counts', () => {
    expect(() =>
      validateEmbeddingResponse(
        {
          data: [
            { index: 0, embedding: [1] },
            { index: 1, embedding: [1, 2] },
          ],
        },
        2,
      ),
    ).toThrow(/inconsistent dimensions/);
    expect(() => validateEmbeddingResponse({ data: [] }, 1)).toThrow(/expected 1/);
  });
});
