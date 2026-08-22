import { err, ok, type Result } from '../result/index.js';
import { InvalidVectorError } from './errors.js';

export function encodeFloat32Vector(
  vector: readonly number[],
  expectedDimensions = vector.length,
): Result<Uint8Array> {
  if (vector.length !== expectedDimensions) {
    return err(
      new InvalidVectorError('Embedding vector dimensions do not match the index identity', {
        actualDimensions: vector.length,
        expectedDimensions,
      }),
    );
  }
  if (vector.some((value) => !Number.isFinite(value) || !Number.isFinite(Math.fround(value)))) {
    return err(
      new InvalidVectorError('Embedding vectors must contain finite Float32-compatible numbers'),
    );
  }
  const bytes = new Uint8Array(vector.length * Float32Array.BYTES_PER_ELEMENT);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let index = 0; index < vector.length; index += 1) {
    view.setFloat32(index * Float32Array.BYTES_PER_ELEMENT, vector[index] ?? 0, true);
  }
  return ok(bytes);
}

export function decodeFloat32Vector(
  bytes: Uint8Array,
  expectedDimensions?: number,
): Result<number[]> {
  if (bytes.byteLength % Float32Array.BYTES_PER_ELEMENT !== 0) {
    return err(new InvalidVectorError('Stored vector byte length is not valid Float32 data'));
  }
  const dimensions = bytes.byteLength / Float32Array.BYTES_PER_ELEMENT;
  if (expectedDimensions !== undefined && dimensions !== expectedDimensions) {
    return err(
      new InvalidVectorError('Stored vector dimensions do not match the index identity', {
        actualDimensions: dimensions,
        expectedDimensions,
      }),
    );
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return ok(
    Array.from({ length: dimensions }, (_, index) =>
      view.getFloat32(index * Float32Array.BYTES_PER_ELEMENT, true),
    ),
  );
}
