import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createSemanticCodeService } from '../../src/app.js';
import { loadConfig } from '../../src/config/index.js';
import { OpenAICompatibleEmbeddingProvider } from '../../src/core/index.js';
import type { EmbeddingProvider } from '../../src/core/index.js';
import {
  startFakeEmbeddingServer,
  type FakeEmbeddingServer,
} from '../helpers/fake-embedding-server.js';

const servers: FakeEmbeddingServer[] = [];
const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
  await Promise.all(tempDirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('health service', () => {
  it('reports validated embedding identity', async () => {
    const server = await startFakeEmbeddingServer({ dimensions: 6 });
    servers.push(server);

    const tempDir = await mkdtemp(join(tmpdir(), 'emcp-health-'));
    tempDirs.push(tempDir);

    const config = await loadConfig({
      env: {
        EMBEDDING_BASE_URL: server.baseUrl,
        EMBEDDING_MODEL: 'test-model',
        SEMANTIC_MCP_DB: join(tempDir, 'index.db'),
      },
    });

    const service = createSemanticCodeService(
      config,
      new OpenAICompatibleEmbeddingProvider({
        baseUrl: server.baseUrl,
        model: 'test-model',
        maximumRetries: 0,
      }),
    );

    const report = await service.health();

    expect(report.embedding.reachable).toBe(true);
    expect(report.embedding.identity?.dimensions).toBe(6);
    expect(report.embedding.profile).toMatchObject({ id: 'generic', version: '1' });
    expect(report.embedding.diagnostics).toMatchObject({ lastSuccessfulBatchSizes: [1] });
    expect(report.index.state).toBe('not-created');
  });

  it('whitelists diagnostics and does not echo hostile provider failures', async () => {
    const tempDir = await mkdtemp(join(tmpdir(), 'emcp-health-'));
    tempDirs.push(tempDir);

    const config = await loadConfig({
      env: {
        SEMANTIC_MCP_DB: join(tempDir, 'index.db'),
      },
    });

    const provider: EmbeddingProvider = {
      identify: () => Promise.reject(new Error('PRIVATE_SOURCE_TEXT api-secret')),
      embed: () => Promise.reject(new Error('unused')),
      diagnostics: () => ({
        configuredBatchSize: 8,
        effectiveBatchSize: 4,
        adaptiveBatching: true,
        totalAdaptiveSplitCount: 2,
        lastAdaptiveSplitCount: 1,
        lastSuccessfulBatchSizes: [2, 2],
        apiKey: 'api-secret',
      }),
    };

    const report = await createSemanticCodeService(config, provider).health();

    expect(report.embedding).toMatchObject({
      reachable: false,
      error: 'Embedding provider health check failed',
      diagnostics: { lastAdaptiveSplitCount: 1, lastSuccessfulBatchSizes: [2, 2] },
    });

    expect(JSON.stringify(report)).not.toMatch(/PRIVATE_SOURCE_TEXT|api-secret/);
  });
});
