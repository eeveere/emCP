import { describe, expect, it } from 'vitest';
import {
  extractScannedFile,
  InvalidChunkingOptionsError,
  type ScannedFile,
} from '../../src/core/index.js';

function scannedFile(content: string): ScannedFile {
  return {
    path: 'src/example.ts',
    absolutePath: 'C:/repository/src/example.ts',
    language: 'typescript',
    size: Buffer.byteLength(content),
    content,
  };
}

describe('line-aware extraction', () => {
  it('is deterministic, line bounded, and overlaps by complete lines', () => {
    const options = { targetTokens: 4, maximumTokens: 5, overlapTokens: 2 };
    const first = extractScannedFile(
      scannedFile('one two\r\nthree four\r\nfive six\r\nseven eight'),
      options,
    );
    const second = extractScannedFile(
      scannedFile('one two\r\nthree four\r\nfive six\r\nseven eight'),
      options,
    );
    expect(second).toEqual(first);
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    expect(first.value.map((chunk) => [chunk.startLine, chunk.endLine])).toEqual([
      [1, 2],
      [2, 3],
      [3, 4],
    ]);
    expect(first.value.map((chunk) => chunk.content)).toEqual([
      'one two\nthree four',
      'three four\nfive six',
      'five six\nseven eight',
    ]);
    expect(new Set(first.value.map((chunk) => chunk.id)).size).toBe(first.value.length);
  });

  it('splits an oversized single line without exceeding maximumTokens', () => {
    const result = extractScannedFile(scannedFile('one two three four five six seven eight nine'), {
      targetTokens: 3,
      maximumTokens: 4,
      overlapTokens: 1,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.length).toBeGreaterThan(1);
    expect(result.value.every((chunk) => chunk.startLine === 1 && chunk.endLine === 1)).toBe(true);
    expect(result.value.every((chunk) => chunk.tokenCount <= 4)).toBe(true);
  });

  it('returns invalid configuration as a Result failure', () => {
    const result = extractScannedFile(scannedFile('hello'), {
      targetTokens: 10,
      maximumTokens: 5,
      overlapTokens: 1,
    });
    expect(!result.ok && result.error).toBeInstanceOf(InvalidChunkingOptionsError);
  });

  it('does not emit trailing whitespace as a zero-token chunk', () => {
    const result = extractScannedFile(scannedFile('value\n\n\n'), {
      targetTokens: 1,
      maximumTokens: 1,
      overlapTokens: 0,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value).toHaveLength(1);
    expect(result.value[0]).toMatchObject({ content: 'value', tokenCount: 1 });
    expect(result.value.every((chunk) => chunk.tokenCount > 0)).toBe(true);
  });
});
