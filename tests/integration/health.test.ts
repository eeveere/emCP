import { afterEach, describe, expect, it } from 'vitest';
import { createSemanticCodeService } from '../../src/app.js';
import { loadConfig } from '../../src/config/index.js';
import { OpenAICompatibleEmbeddingProvider } from '../../src/core/index.js';
import type { EmbeddingProvider } from '../../src/core/index.js';
import {
  startFakeEmbeddingServer,
  type FakeEmbeddingServer,
} from '../helpers/fake-embedding-server.js';

const servers: FakeEmbeddingServer[] = [];
afterEach(async () => Promise.all(servers.splice(0).map((server) => server.close())));

describe('health service', () => {
  it('reports validated embedding identity', async () => {
    const server = await startFakeEmbeddingServer({ dimensions: 6 });
    servers.push(server);
    const config = await loadConfig({
      env: { EMBEDDING_BASE_URL: server.baseUrl, EMBEDDING_MODEL: 'test-model' },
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
    const config = await loadConfig({ env: {} });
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
