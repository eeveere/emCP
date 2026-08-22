import { EmbeddingError } from './errors.js';

interface EmbeddingDatum {
  index: number;
  embedding: number[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export function validateEmbeddingResponse(payload: unknown, expectedCount: number): number[][] {
  if (!isRecord(payload) || !Array.isArray(payload.data)) {
    throw new EmbeddingError('Embedding response must contain a data array', 'malformed-response');
  }
  if (payload.data.length !== expectedCount) {
    throw new EmbeddingError(
      `Embedding response contained ${payload.data.length} vectors; expected ${expectedCount}`,
      'malformed-response',
    );
  }

  const parsed = payload.data.map((item, position): EmbeddingDatum => {
    if (!isRecord(item) || !Number.isInteger(item.index) || !Array.isArray(item.embedding)) {
      throw new EmbeddingError(`Embedding item ${position} is malformed`, 'malformed-response');
    }
    if (item.embedding.length === 0) {
      throw new EmbeddingError(`Embedding item ${position} is empty`, 'malformed-response');
    }
    const vector = item.embedding.map((value, dimension) => {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        throw new EmbeddingError(
          `Embedding item ${position}, dimension ${dimension} is not a finite number`,
          'malformed-response',
        );
      }
      return value;
    });
    return { index: item.index as number, embedding: vector };
  });

  const byIndex = new Map(parsed.map((item) => [item.index, item.embedding]));
  if (byIndex.size !== expectedCount) {
    throw new EmbeddingError('Embedding response contains duplicate indexes', 'malformed-response');
  }
  const ordered = Array.from({ length: expectedCount }, (_, index) => byIndex.get(index));
  if (ordered.some((vector) => vector === undefined)) {
    throw new EmbeddingError('Embedding response indexes are not contiguous', 'malformed-response');
  }
  const vectors = ordered as number[][];
  const dimensions = vectors[0]?.length;
  if (dimensions === undefined || vectors.some((vector) => vector.length !== dimensions)) {
    throw new EmbeddingError(
      'Embedding response vectors have inconsistent dimensions',
      'malformed-response',
    );
  }
  return vectors;
}
