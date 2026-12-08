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

const PLATFORM_IS_LITTLE_ENDIAN = new Uint8Array(new Float32Array([1]).buffer)[3] === 63;

/**
 * Decodes a stored vector into a Float32Array without converting each value to a JS number.
 * When the blob owns its whole, 4-byte-aligned buffer on a little-endian platform, the result is
 * a view over those bytes; otherwise the bytes are copied once (still without per-value work, or
 * with DataView reads on a big-endian platform). The view never aliases memory shared with
 * other blobs.
 */
export function decodeFloat32VectorView(
  bytes: Uint8Array,
  expectedDimensions?: number,
): Result<Float32Array> {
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
  if (!PLATFORM_IS_LITTLE_ENDIAN) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const values = new Float32Array(dimensions);
    for (let index = 0; index < dimensions; index += 1) {
      values[index] = view.getFloat32(index * Float32Array.BYTES_PER_ELEMENT, true);
    }
    return ok(values);
  }
  const ownsBuffer = bytes.byteOffset === 0 && bytes.buffer.byteLength === bytes.byteLength;
  return ok(new Float32Array(ownsBuffer ? bytes.buffer : bytes.slice().buffer, 0, dimensions));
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
