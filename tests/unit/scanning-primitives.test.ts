import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  detectLanguage,
  isPathInsideRoot,
  isProbablyBinary,
  normalizeRepositoryPath,
} from '../../src/core/index.js';

describe('repository path safety', () => {
  it('normalizes platform separators to repository-relative paths', () => {
    expect(normalizeRepositoryPath('.\\src\\feature.ts')).toBe('src/feature.ts');
    expect(normalizeRepositoryPath('docs/../src/index.ts')).toBe('src/index.ts');
  });

  it.each(['../secret', 'src/../../secret', '/absolute/path', 'C:\\absolute\\path', 'bad\0path'])(
    'rejects unsafe path %s',
    (candidate) =>
      expect(() => normalizeRepositoryPath(candidate)).toThrow(/Unsafe repository path/),
  );

  it('distinguishes descendants from prefix lookalikes', () => {
    const root = path.resolve('repository');
    expect(isPathInsideRoot(root, path.join(root, 'src', 'index.ts'))).toBe(true);
    expect(isPathInsideRoot(root, path.resolve(`${root}-other`, 'secret.ts'))).toBe(false);
  });
});

describe('binary detection', () => {
  it('accepts UTF-8 source and rejects null/control-heavy content', () => {
    expect(isProbablyBinary(new TextEncoder().encode('const greeting = "héllo";\n'))).toBe(false);
    expect(isProbablyBinary(Uint8Array.from([1, 2, 0, 4]))).toBe(true);
    expect(
      isProbablyBinary(Uint8Array.from({ length: 100 }, (_, index) => (index % 2 === 0 ? 1 : 2))),
    ).toBe(true);
  });
});

describe('language detection', () => {
  it.each([
    ['src/server.ts', 'typescript'],
    ['src/component.tsx', 'typescriptreact'],
    ['README.md', 'markdown'],
    ['Dockerfile', 'dockerfile'],
    ['unknown.data', 'text'],
  ])('maps %s to %s', (file, language) => expect(detectLanguage(file)).toBe(language));
});
