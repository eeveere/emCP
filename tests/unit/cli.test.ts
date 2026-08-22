import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SemanticCodeService } from '../../src/app.js';
import { runCli } from '../../src/cli/main.js';
import { loadConfig } from '../../src/config/index.js';
import {
  ApplicationError,
  err,
  ok,
  type ExtractionReport,
  type IndexBuildReport,
  type IndexStatus,
  type SemanticSearchReport,
} from '../../src/core/index.js';

afterEach(() => vi.restoreAllMocks());

describe('CLI Result boundary', () => {
  it('runs semantic search with limits and prints ranked JSON results', async () => {
    const output: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      output.push(String(chunk));
      return true;
    });
    const report: SemanticSearchReport = {
      databasePath: 'index.db',
      generationId: 3,
      model: 'model-a',
      dimensions: 2,
      searchedChunkCount: 4,
      resultCount: 1,
      strategy: 'hybrid',
      semanticCandidateCount: 4,
      lexicalCandidateCount: 1,
      fusedCandidateCount: 4,
      results: [
        {
          id: 'auth-chunk',
          ordinal: 0,
          score: 0.95,
          path: 'src/auth.ts',
          language: 'typescript',
          startLine: 1,
          endLine: 4,
          tokenCount: 12,
          content: 'export function authenticate() {}\u001b[31m',
          semanticScore: 0.91,
          semanticRank: 1,
          lexicalScore: 2.5,
          lexicalRank: 1,
        },
      ],
    };
    const search = vi.fn(() => Promise.resolve(ok(report)));
    const service: SemanticCodeService = {
      health: () => Promise.reject(new Error('unused')),
      previewIndex: () => Promise.reject(new Error('unused')),
      extractIndex: () => Promise.reject(new Error('unused')),
      buildIndex: () => Promise.reject(new Error('unused')),
      indexStatus: () => Promise.reject(new Error('unused')),
      search,
      embeddingTest: () => Promise.reject(new Error('unused')),
      close: () => Promise.resolve(),
    };
    const config = await loadConfig({ env: {}, cwd: process.cwd() });

    await expect(
      runCli(
        ['search', 'authentication behavior', '--limit', '1', '--path', 'src', '--json'],
        config,
        service,
      ),
    ).resolves.toBe(0);
    expect(search).toHaveBeenCalledWith('authentication behavior', { limit: 1, paths: ['src'] });
    expect(JSON.parse(output.join(''))).toMatchObject({
      generationId: 3,
      strategy: 'hybrid',
      semanticCandidateCount: 4,
      lexicalCandidateCount: 1,
      fusedCandidateCount: 4,
      results: [
        {
          path: 'src/auth.ts',
          score: 0.95,
          semanticScore: 0.91,
          lexicalScore: 2.5,
        },
      ],
    });

    output.length = 0;
    await expect(runCli(['search', 'authentication behavior'], config, service)).resolves.toBe(0);
    expect(output.join('')).toContain('\\u001b[31m');
    expect(output.join('')).not.toContain('\u001b');
    expect(output.join('')).toContain('(hybrid score 0.9500)');
  });

  it('prints a JSON-safe extraction failure with a stable exit code', async () => {
    const output: string[] = [];
    const errors: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      output.push(String(chunk));
      return true;
    });
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      errors.push(String(chunk));
      return true;
    });
    const extractionError = new ApplicationError('unable to extract', 'extract.failed', {
      apiKey: 'must-not-leak',
    });
    const service: SemanticCodeService = {
      health: () => Promise.reject(new Error('unused')),
      previewIndex: () => Promise.reject(new Error('unused')),
      extractIndex: () => Promise.resolve(err(extractionError)),
      buildIndex: () => Promise.reject(new Error('unused')),
      indexStatus: () => Promise.reject(new Error('unused')),
      search: () => Promise.reject(new Error('unused')),
      embeddingTest: () => Promise.reject(new Error('unused')),
      close: () => Promise.resolve(),
    };
    const config = await loadConfig({ env: {}, cwd: process.cwd() });

    await expect(runCli(['extract', '--json'], config, service)).resolves.toBe(1);
    expect(errors).toEqual([]);
    const payload = JSON.parse(output.join('')) as {
      ok: boolean;
      error: { code: string; details: { apiKey: string } };
    };
    expect(payload).toMatchObject({
      ok: false,
      error: { code: 'extract.failed', details: { apiKey: '[redacted]' } },
    });
    expect(output.join('')).not.toContain('must-not-leak');
  });

  it('prints extraction metadata without dumping source content', async () => {
    const output: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      output.push(String(chunk));
      return true;
    });
    const chunk = {
      id: 'chunk-id',
      ordinal: 0,
      path: 'src/secret.ts',
      language: 'typescript',
      startLine: 1,
      endLine: 1,
      tokenCount: 1,
      content: 'TOP_SECRET_SOURCE',
      embeddingText: 'path: src/secret.ts\n\nTOP_SECRET_SOURCE',
    };
    const report: ExtractionReport = {
      repositoryRoot: process.cwd(),
      scannedFileCount: 1,
      extractedFileCount: 1,
      chunkCount: 1,
      chunkerVersion: 'line-aware-v1',
      files: [
        {
          path: chunk.path,
          language: chunk.language,
          size: chunk.content.length,
          contentHash: 'a'.repeat(64),
          chunks: [chunk],
        },
      ],
      chunks: [chunk],
      skippedFiles: [],
      warnings: [],
    };
    const service: SemanticCodeService = {
      health: () => Promise.reject(new Error('unused')),
      previewIndex: () => Promise.reject(new Error('unused')),
      extractIndex: () => Promise.resolve(ok(report)),
      buildIndex: () => Promise.reject(new Error('unused')),
      indexStatus: () => Promise.reject(new Error('unused')),
      search: () => Promise.reject(new Error('unused')),
      embeddingTest: () => Promise.reject(new Error('unused')),
      close: () => Promise.resolve(),
    };
    const config = await loadConfig({ env: {}, cwd: process.cwd() });

    await expect(runCli(['extract', '--json'], config, service)).resolves.toBe(0);
    expect(output.join('')).not.toContain('TOP_SECRET_SOURCE');
    expect(JSON.parse(output.join(''))).toMatchObject({
      chunkCount: 1,
      chunks: [{ id: 'chunk-id', path: 'src/secret.ts' }],
      truncatedChunkCount: 0,
    });
  });

  it('reads durable status without invoking an embedding diagnostic', async () => {
    const output: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      output.push(String(chunk));
      return true;
    });
    const status: IndexStatus = {
      databasePath: 'index.db',
      schemaVersion: 1,
      state: 'ready',
      activeGeneration: {
        id: 4,
        state: 'active',
        identity: {
          repositoryRoot: process.cwd(),
          provider: 'fake',
          baseUrl: 'http://127.0.0.1/v1',
          model: 'model-a',
          dimensions: 3,
          chunkerVersion: 'line-aware-v1',
          embeddingTextVersion: 'chunk-context-v1',
          vectorFormat: 'float32-le-v1',
        },
        createdAt: '2026-08-14T12:00:00.000Z',
        completedAt: '2026-08-14T12:01:00.000Z',
        fileCount: 2,
        chunkCount: 3,
      },
    };
    const embeddingTest = vi.fn(() => Promise.reject(new Error('must not run')));
    const service: SemanticCodeService = {
      health: () => Promise.reject(new Error('unused')),
      previewIndex: () => Promise.reject(new Error('unused')),
      extractIndex: () => Promise.reject(new Error('unused')),
      buildIndex: () => Promise.reject(new Error('unused')),
      indexStatus: () => Promise.resolve(ok(status)),
      search: () => Promise.reject(new Error('unused')),
      embeddingTest,
      close: () => Promise.resolve(),
    };
    const config = await loadConfig({ env: {}, cwd: process.cwd() });

    await expect(runCli(['status', '--json'], config, service)).resolves.toBe(0);
    expect(JSON.parse(output.join(''))).toMatchObject({
      state: 'ready',
      activeGeneration: { id: 4, chunkCount: 3 },
    });
    expect(embeddingTest).not.toHaveBeenCalled();
  });

  it('requires explicit force for rebuild and passes it to the service', async () => {
    const output: string[] = [];
    const errors: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      output.push(String(chunk));
      return true;
    });
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      errors.push(String(chunk));
      return true;
    });
    const generation: IndexBuildReport['generation'] = {
      id: 2,
      state: 'active',
      identity: {
        repositoryRoot: process.cwd(),
        provider: 'fake',
        baseUrl: 'http://127.0.0.1/v1',
        model: 'model-b',
        dimensions: 3,
        chunkerVersion: 'line-aware-v1',
        embeddingTextVersion: 'chunk-context-v1',
        vectorFormat: 'float32-le-v1',
      },
      createdAt: '2026-08-14T12:00:00.000Z',
      completedAt: '2026-08-14T12:01:00.000Z',
      fileCount: 1,
      chunkCount: 1,
    };
    const buildIndex = vi.fn(() =>
      Promise.resolve(
        ok({
          databasePath: 'index.db',
          generation,
          scannedFileCount: 1,
          skippedFiles: [],
          warnings: [],
        }),
      ),
    );
    const service: SemanticCodeService = {
      health: () => Promise.reject(new Error('unused')),
      previewIndex: () => Promise.reject(new Error('unused')),
      extractIndex: () => Promise.reject(new Error('unused')),
      buildIndex,
      indexStatus: () => Promise.reject(new Error('unused')),
      search: () => Promise.reject(new Error('unused')),
      embeddingTest: () => Promise.reject(new Error('unused')),
      close: () => Promise.resolve(),
    };
    const config = await loadConfig({ env: {}, cwd: process.cwd() });

    await expect(runCli(['rebuild'], config, service)).resolves.toBe(64);
    expect(buildIndex).not.toHaveBeenCalled();
    await expect(runCli(['rebuild', '--force', '--json'], config, service)).resolves.toBe(0);
    expect(buildIndex).toHaveBeenCalledWith({ force: true });
    expect(JSON.parse(output.join(''))).toMatchObject({ generation: { id: 2 } });
    expect(errors.join('')).toContain('requires --force');
  });

  it('reports an incremental no-op without claiming a generation was activated', async () => {
    const output: string[] = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
      output.push(String(chunk));
      return true;
    });
    vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const report: IndexBuildReport = {
      databasePath: 'index.db',
      generation: {
        id: 7,
        state: 'active',
        identity: {
          repositoryRoot: process.cwd(),
          provider: 'fake',
          baseUrl: 'http://127.0.0.1/v1',
          model: 'model-a',
          dimensions: 3,
          chunkerVersion: 'line-aware-v1',
          embeddingTextVersion: 'chunk-context-v1',
          vectorFormat: 'float32-le-v1',
        },
        createdAt: '2026-08-14T12:00:00.000Z',
        completedAt: '2026-08-14T12:01:00.000Z',
        fileCount: 2,
        chunkCount: 3,
      },
      mode: 'incremental',
      generationChanged: false,
      changes: {
        addedFileCount: 0,
        modifiedFileCount: 0,
        deletedFileCount: 0,
        unchangedFileCount: 2,
        embeddedChunkCount: 0,
        reusedChunkCount: 3,
      },
      scannedFileCount: 2,
      skippedFiles: [],
      warnings: [],
    };
    const buildIndex = vi.fn(() => Promise.resolve(ok(report)));
    const service: SemanticCodeService = {
      health: () => Promise.reject(new Error('unused')),
      previewIndex: () => Promise.reject(new Error('unused')),
      extractIndex: () => Promise.reject(new Error('unused')),
      buildIndex,
      indexStatus: () => Promise.reject(new Error('unused')),
      search: () => Promise.reject(new Error('unused')),
      embeddingTest: () => Promise.reject(new Error('unused')),
      close: () => Promise.resolve(),
    };
    const config = await loadConfig({ env: {}, cwd: process.cwd() });

    await expect(runCli(['index'], config, service)).resolves.toBe(0);
    expect(output.join('')).toContain('Index unchanged; active generation: 7');
    expect(output.join('')).toContain('Chunk work: embedded=0, reused=3');
    expect(output.join('')).not.toContain('Activated generation');
  });

  it('rejects a missing path value before a replacement index can start', async () => {
    const errors: string[] = [];
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      errors.push(String(chunk));
      return true;
    });
    const buildIndex = vi.fn(() => Promise.reject(new Error('must not run')));
    const service: SemanticCodeService = {
      health: () => Promise.reject(new Error('unused')),
      previewIndex: () => Promise.reject(new Error('unused')),
      extractIndex: () => Promise.reject(new Error('unused')),
      buildIndex,
      indexStatus: () => Promise.reject(new Error('unused')),
      search: () => Promise.reject(new Error('unused')),
      embeddingTest: () => Promise.reject(new Error('unused')),
      close: () => Promise.resolve(),
    };
    const config = await loadConfig({ env: {}, cwd: process.cwd() });

    await expect(runCli(['index', '--path', '--json'], config, service)).resolves.toBe(64);
    expect(buildIndex).not.toHaveBeenCalled();
    expect(errors.join('')).toContain('--path requires a repository-relative path');
  });
});
