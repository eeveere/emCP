import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createSemanticCodeService } from '../../src/app.js';
import { loadConfig } from '../../src/config/index.js';
import {
  err,
  ExtractionError,
  type EmbeddingProvider,
  type FileExtractor,
} from '../../src/core/index.js';

const temporaryDirectories: string[] = [];

afterEach(async () =>
  Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  ),
);

async function fixtureRoot(): Promise<string> {
  const root = await mkdtemp(path.join(process.cwd(), '.extraction-test-'));
  temporaryDirectories.push(root);
  await mkdir(path.join(root, 'src'), { recursive: true });
  await writeFile(
    path.join(root, 'src', 'feature.ts'),
    ['export function feature(): string {', "  return 'semantic behavior';", '}', ''].join('\n'),
  );
  return root;
}

describe('scan to extraction integration', () => {
  it('returns extraction failures unchanged and never calls embeddings', async () => {
    const root = await fixtureRoot();
    const config = await loadConfig({ cwd: root, env: { SEMANTIC_MCP_ROOT: root } });
    let embeddingCalls = 0;
    const provider: EmbeddingProvider = {
      identify: () => {
        embeddingCalls += 1;
        return Promise.resolve({
          provider: 'fake',
          baseUrl: 'http://127.0.0.1',
          model: 'fake',
          dimensions: 2,
        });
      },
      embed: () => {
        embeddingCalls += 1;
        return Promise.resolve([[1, 0]]);
      },
    };
    const sentinel = new ExtractionError('injected extraction failure', 'extract.injected');
    const extractor: FileExtractor = { extract: () => err(sentinel) };
    const result = await createSemanticCodeService(config, provider, { extractor }).extractIndex();

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toBe(sentinel);
    expect(embeddingCalls).toBe(0);
    expect(JSON.stringify(result)).toContain('injected extraction failure');
  });

  it('scans and extracts deterministic chunks without embedding', async () => {
    const root = await fixtureRoot();
    const config = await loadConfig({ cwd: root, env: { SEMANTIC_MCP_ROOT: root } });
    let embeddingCalls = 0;
    const provider: EmbeddingProvider = {
      identify: () => {
        embeddingCalls += 1;
        return Promise.reject(new Error('not expected'));
      },
      embed: () => {
        embeddingCalls += 1;
        return Promise.reject(new Error('not expected'));
      },
    };
    const service = createSemanticCodeService(config, provider);
    const first = await service.extractIndex();
    const second = await service.extractIndex();
    expect(first).toEqual(second);
    expect(first.ok && first.value.chunkCount).toBeGreaterThan(0);
    expect(embeddingCalls).toBe(0);
  });
});
