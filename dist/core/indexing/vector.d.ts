import { type Result } from '../result/index.js';
export declare function encodeFloat32Vector(vector: readonly number[], expectedDimensions?: number): Result<Uint8Array>;
/**
 * Decodes a stored vector into a Float32Array without converting each value to a JS number.
 * When the blob owns its whole, 4-byte-aligned buffer on a little-endian platform, the result is
 * a view over those bytes; otherwise the bytes are copied once (still without per-value work, or
 * with DataView reads on a big-endian platform). The view never aliases memory shared with
 * other blobs.
 */
export declare function decodeFloat32VectorView(bytes: Uint8Array, expectedDimensions?: number): Result<Float32Array>;
export declare function decodeFloat32Vector(bytes: Uint8Array, expectedDimensions?: number): Result<number[]>;
//# sourceMappingURL=vector.d.ts.map