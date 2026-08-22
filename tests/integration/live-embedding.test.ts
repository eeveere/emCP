import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createSemanticCodeService } from '../../src/app.js';
import { loadConfig } from '../../src/config/index.js';
import {
  createEmbeddingInputProfile,
  OpenAICompatibleEmbeddingProvider,
  prepareEmbeddingInputs,
  evaluateRetrievalRankings,
  readActiveGenerationChunks,
} from '../../src/core/index.js';

const enabled = process.env.RUN_LIVE_EMBEDDING_TEST === '1';

describe.skipIf(!enabled)('live embedding endpoint', () => {
  it('reaches the configured endpoint and returns finite dimensions', async () => {
    const config = await loadConfig();
    const profile = createEmbeddingInputProfile(config.embedding.profile);
    expect(profile.ok).toBe(true);
    if (!profile.ok) return;
    const diagnostic = await prepareEmbeddingInputs(
      profile.value,
      ['semantic-code-mcp live certification probe'],
      'diagnostic',
    );
    expect(diagnostic.ok).toBe(true);
    if (!diagnostic.ok) return;
    const identity = await new OpenAICompatibleEmbeddingProvider(config.embedding).identify(
      undefined,
      diagnostic.value[0],
    );
    expect(identity.dimensions).toBeGreaterThan(0);
  }, 130_000);

  it('records model-neutral retrieval metrics for the configured profile', async () => {
    const fixtureRoot = path.resolve('tests/fixtures/live-certification');
    const databaseDirectory = await mkdtemp(path.join(tmpdir(), 'semantic-live-certification-'));
    try {
      const config = await loadConfig({
        cwd: fixtureRoot,
        env: {
          ...process.env,
          SEMANTIC_MCP_ROOT: fixtureRoot,
          SEMANTIC_MCP_DB: path.join(databaseDirectory, 'index.db'),
        },
      });
      const service = createSemanticCodeService(config);
      const built = await service.buildIndex({ force: true });
      expect(built.ok).toBe(true);
      if (!built.ok) return;
      const stored = readActiveGenerationChunks(
        config.databasePath,
        built.value.generation.id,
        built.value.generation.identity.dimensions,
      );
      expect(stored.ok).toBe(true);
      if (!stored.ok) return;
      const cases = JSON.parse(
        await readFile(path.join(fixtureRoot, 'relevance.json'), 'utf8'),
      ) as { id: string; query: string; relevantPaths: string[] }[];
      const rankings = [];
      for (const evaluationCase of cases) {
        const searched = await service.search(evaluationCase.query, { limit: 8 });
        expect(searched.ok).toBe(true);
        if (!searched.ok) return;
        rankings.push({
          id: evaluationCase.id,
          query: evaluationCase.query,
          relevantIds: stored.value
            .filter((chunk) => evaluationCase.relevantPaths.includes(chunk.path))
            .map((chunk) => chunk.id),
          retrievedIds: searched.value.results.map((result) => result.id),
        });
      }
      const evaluated = evaluateRetrievalRankings(rankings, 8);
      expect(evaluated.ok).toBe(true);
      if (!evaluated.ok) return;
      process.stderr.write(
        `Live retrieval metrics (${built.value.generation.identity.embeddingProfile?.id ?? 'generic'}): ${JSON.stringify(evaluated.value.metrics)}\n`,
      );
      expect(evaluated.value.caseCount).toBe(cases.length);
    } finally {
      await rm(databaseDirectory, { recursive: true, force: true });
    }
  }, 300_000);
});
