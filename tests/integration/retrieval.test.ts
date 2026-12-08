import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createSemanticCodeService } from '../../src/app.js';
import { loadConfig, type RuntimeConfig } from '../../src/config/index.js';
import {
  IndexNotReadyError,
  InvalidSemanticVectorError,
  RetrievalIdentityMismatchError,
  SQLiteIndexStore,
  UnsafeRepositoryPathError,
  ok,
  searchRepository,
  type EmbeddingIdentity,
  type EmbeddingProvider,
  type ExtractionReport,
} from '../../src/core/index.js';

const temporaryDirectories: string[] = [];

afterEach(async () =>
  Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  ),
);

class SemanticEmbeddingProvider implements EmbeddingProvider {
  public identifyCalls = 0;
  public readonly embedInputs: string[][] = [];

  public constructor(
    private readonly identity: EmbeddingIdentity = {
      provider: 'fake',
      baseUrl: 'http://127.0.0.1/v1',
      model: 'semantic-model',
      dimensions: 2,
    },
  ) {}

  public identify(): Promise<EmbeddingIdentity> {
    this.identifyCalls += 1;
    return Promise.resolve(this.identity);
  }

  public embed(inputs: string[]): Promise<number[][]> {
    this.embedInputs.push([...inputs]);
    return Promise.resolve(
      inputs.map((input) => {
        const normalized = input.toLowerCase();
        if (normalized.includes('authenticate users') || normalized === 'authentication behavior') {
          return [1, 0];
        }
        if (normalized.includes('persist database') || normalized === 'database persistence') {
          return [0, 1];
        }
        return [0.5, 0.5];
      }),
    );
  }
}

/** Same fake, but describes itself, so search must not send a dimension probe. */
class DescribingEmbeddingProvider extends SemanticEmbeddingProvider {
  public constructor(
    private readonly description: EmbeddingIdentity = {
      provider: 'fake',
      baseUrl: 'http://127.0.0.1/v1',
      model: 'semantic-model',
      dimensions: 2,
    },
    private readonly vectorDimensions = 2,
  ) {
    super(description);
  }

  public describe() {
    const { provider, baseUrl, model } = this.description;
    return { provider, baseUrl, model };
  }

  public override async embed(inputs: string[]): Promise<number[][]> {
    const vectors = await super.embed(inputs);
    return vectors.map((vector) =>
      Array.from({ length: this.vectorDimensions }, (_, index) => vector[index] ?? 0.25),
    );
  }
}

async function fixture(): Promise<RuntimeConfig> {
  const root = await mkdtemp(path.join(process.cwd(), '.retrieval-test-'));
  temporaryDirectories.push(root);
  await mkdir(path.join(root, 'src'), { recursive: true });
  await writeFile(
    path.join(root, 'src', 'auth.ts'),
    'export function authenticate(): void {\n  // authenticate users securely\n}\n',
  );
  await writeFile(
    path.join(root, 'src', 'database.ts'),
    'export function save(): void {\n  // persist database records\n}\n',
  );
  return loadConfig({
    cwd: root,
    env: {
      SEMANTIC_MCP_ROOT: root,
      EMBEDDING_MODEL: 'semantic-model',
      EMBEDDING_BATCH_SIZE: '8',
    },
  });
}

describe('semantic repository retrieval', () => {
  it('ranks active-generation chunks and applies limits and path filters', async () => {
    const config = await fixture();
    const embeddings = new SemanticEmbeddingProvider();
    const service = createSemanticCodeService(config, embeddings);
    const built = await service.buildIndex();
    expect(built.ok).toBe(true);

    const authentication = await service.search('authentication behavior', { limit: 1 });
    expect(authentication).toMatchObject({
      ok: true,
      value: {
        model: 'semantic-model',
        strategy: 'hybrid',
        searchedChunkCount: 2,
        semanticCandidateCount: 2,
        lexicalCandidateCount: 0,
        resultCount: 1,
        results: [{ path: 'src/auth.ts', score: 0.5, semanticScore: 1, semanticRank: 1 }],
      },
    });
    if (!authentication.ok) return;
    expect(authentication.value.results[0]?.content).toContain('authenticate users');
    expect(authentication.value.results[0]).not.toHaveProperty('embeddingText');

    const filtered = await service.search('authentication behavior', {
      paths: ['src/database.ts'],
    });
    expect(filtered).toMatchObject({
      ok: true,
      value: {
        searchedChunkCount: 1,
        results: [{ path: 'src/database.ts', score: 0.5, semanticScore: 0 }],
      },
    });
  });

  it('uses exact lexical evidence to rescue a lower-ranked semantic candidate', async () => {
    const config = await fixture();
    const embeddings = new SemanticEmbeddingProvider();
    const service = createSemanticCodeService(config, embeddings);
    expect((await service.buildIndex()).ok).toBe(true);

    const result = await service.search('save', { limit: 1 });
    expect(result).toMatchObject({
      ok: true,
      value: {
        strategy: 'hybrid',
        semanticCandidateCount: 2,
        lexicalCandidateCount: 1,
        fusedCandidateCount: 2,
        results: [
          {
            path: 'src/database.ts',
            semanticRank: 2,
            lexicalRank: 1,
          },
        ],
      },
    });
    if (!result.ok) return;
    expect(result.value.results[0]?.score).toBeGreaterThan(0.98);
    expect(result.value.results[0]?.lexicalScore).toBeGreaterThan(0);

    await expect(service.search('" OR *', { limit: 1 })).resolves.toMatchObject({
      ok: true,
      value: { strategy: 'hybrid', resultCount: 1 },
    });
  });

  it('treats wildcard characters in lexical path filters as literal path characters', async () => {
    const config = await fixture();
    await mkdir(path.join(config.root, 'src', 'literal_%'), { recursive: true });
    await mkdir(path.join(config.root, 'src', 'literal_X'), { recursive: true });
    await writeFile(
      path.join(config.root, 'src', 'literal_%', 'match.ts'),
      'export const wildcardNeedle = true;\n',
    );
    await writeFile(
      path.join(config.root, 'src', 'literal_X', 'other.ts'),
      'export const wildcardNeedle = false;\n',
    );
    const embeddings = new SemanticEmbeddingProvider();
    const service = createSemanticCodeService(config, embeddings);
    expect((await service.buildIndex()).ok).toBe(true);

    await expect(
      service.search('wildcardNeedle', { paths: ['src/literal_%'], limit: 2 }),
    ).resolves.toMatchObject({
      ok: true,
      value: {
        searchedChunkCount: 1,
        lexicalCandidateCount: 1,
        results: [{ path: 'src/literal_%/match.ts', lexicalRank: 1 }],
      },
    });
  });

  it('rejects malformed injected lexical and fusion matches at the retrieval boundary', async () => {
    const config = await fixture();
    const embeddings = new SemanticEmbeddingProvider();
    const service = createSemanticCodeService(config, embeddings);
    expect((await service.buildIndex()).ok).toBe(true);

    const malformedLexical = await searchRepository(
      config,
      embeddings,
      'authentication',
      {},
      {
        lexicalSearch: { search: () => ok([{ key: 999, score: 1 }]) },
      },
    );
    expect(!malformedLexical.ok && malformedLexical.error).toBeInstanceOf(
      InvalidSemanticVectorError,
    );

    const missingLexicalList = await searchRepository(
      config,
      embeddings,
      'authentication',
      {},
      { lexicalSearch: { search: () => ok(null as never) } },
    );
    expect(!missingLexicalList.ok && missingLexicalList.error).toBeInstanceOf(
      InvalidSemanticVectorError,
    );

    const malformedFusion = await searchRepository(
      config,
      embeddings,
      'authentication',
      {},
      {
        fusion: {
          fuse: () => ok([{ key: 0, score: 2, semanticRank: 1, semanticScore: 1 }]),
        },
      },
    );
    expect(!malformedFusion.ok && malformedFusion.error).toBeInstanceOf(InvalidSemanticVectorError);
  });

  it('fails locally when no active generation exists', async () => {
    const config = await fixture();
    const embeddings = new SemanticEmbeddingProvider();
    const result = await createSemanticCodeService(config, embeddings).search('authentication');
    expect(!result.ok && result.error).toBeInstanceOf(IndexNotReadyError);
    expect(embeddings.identifyCalls).toBe(0);
    expect(embeddings.embedInputs).toEqual([]);
  });

  it('rejects identity changes before embedding the query', async () => {
    const config = await fixture();
    const initial = createSemanticCodeService(config, new SemanticEmbeddingProvider());
    expect((await initial.buildIndex()).ok).toBe(true);

    const changedProvider = new SemanticEmbeddingProvider({
      provider: 'fake',
      baseUrl: 'http://127.0.0.1/v1',
      model: 'different-model',
      dimensions: 2,
    });
    const result = await createSemanticCodeService(config, changedProvider).search(
      'authentication',
    );
    expect(!result.ok && result.error).toBeInstanceOf(RetrievalIdentityMismatchError);
    expect(changedProvider.identifyCalls).toBe(1);
    expect(changedProvider.embedInputs).toEqual([]);
  });

  it('sends only the query embedding when the provider describes itself', async () => {
    const config = await fixture();
    const embeddings = new DescribingEmbeddingProvider();
    const service = createSemanticCodeService(config, embeddings);
    expect((await service.buildIndex()).ok).toBe(true);
    const identifyCallsAfterBuild = embeddings.identifyCalls;
    const embedCallsAfterBuild = embeddings.embedInputs.length;

    const result = await service.search('authentication behavior', { limit: 1 });
    expect(result).toMatchObject({ ok: true, value: { results: [{ path: 'src/auth.ts' }] } });
    expect(embeddings.identifyCalls).toBe(identifyCallsAfterBuild);
    expect(embeddings.embedInputs.slice(embedCallsAfterBuild)).toEqual([
      ['authentication behavior'],
    ]);
  });

  it('rejects a described model change without any endpoint traffic', async () => {
    const config = await fixture();
    expect(
      (await createSemanticCodeService(config, new DescribingEmbeddingProvider()).buildIndex()).ok,
    ).toBe(true);

    const changed = new DescribingEmbeddingProvider({
      provider: 'fake',
      baseUrl: 'http://127.0.0.1/v1',
      model: 'different-model',
      dimensions: 2,
    });
    const result = await createSemanticCodeService(config, changed).search('authentication');
    expect(!result.ok && result.error).toBeInstanceOf(RetrievalIdentityMismatchError);
    expect(changed.identifyCalls).toBe(0);
    expect(changed.embedInputs).toEqual([]);
  });

  it('rejects a dimension change detected from the query vector', async () => {
    const config = await fixture();
    expect(
      (await createSemanticCodeService(config, new DescribingEmbeddingProvider()).buildIndex()).ok,
    ).toBe(true);

    const resized = new DescribingEmbeddingProvider(undefined, 3);
    const result = await createSemanticCodeService(config, resized).search('authentication');
    expect(!result.ok && result.error).toBeInstanceOf(RetrievalIdentityMismatchError);
    expect(!result.ok && result.error).toMatchObject({
      details: { activeDimensions: 2, configuredDimensions: 3 },
    });
    expect(resized.identifyCalls).toBe(0);
    expect(resized.embedInputs).toEqual([['authentication']]);
  });

  it('separates Nomic document, query, and diagnostic inputs and rejects profile drift', async () => {
    const config = await fixture();
    const nomicConfig: RuntimeConfig = {
      ...config,
      embedding: { ...config.embedding, profile: { id: 'nomic-v1.5' } },
    };
    const embeddings = new SemanticEmbeddingProvider();
    const nomic = createSemanticCodeService(nomicConfig, embeddings);
    expect((await nomic.buildIndex()).ok).toBe(true);
    expect(
      embeddings.embedInputs.flat().some((input) => input.startsWith('search_document: ')),
    ).toBe(true);

    const searched = await nomic.search('authentication behavior', { limit: 1 });
    expect(searched).toMatchObject({
      ok: true,
      value: { embedding: { profile: { id: 'nomic-v1.5' } } },
    });
    expect(embeddings.embedInputs.at(-1)).toEqual(['search_query: authentication behavior']);

    const genericProvider = new SemanticEmbeddingProvider();
    const drifted = await createSemanticCodeService(config, genericProvider).search(
      'authentication behavior',
    );
    expect(!drifted.ok && drifted.error).toBeInstanceOf(RetrievalIdentityMismatchError);
    expect(genericProvider.embedInputs).toEqual([]);
  });

  it('rejects unsafe path filters without endpoint traffic', async () => {
    const config = await fixture();
    const embeddings = new SemanticEmbeddingProvider();
    const service = createSemanticCodeService(config, embeddings);
    expect((await service.buildIndex()).ok).toBe(true);
    const callsBeforeSearch = embeddings.identifyCalls + embeddings.embedInputs.length;

    const result = await service.search('authentication', { paths: ['../outside'] });
    expect(!result.ok && result.error).toBeInstanceOf(UnsafeRepositoryPathError);
    expect(embeddings.identifyCalls + embeddings.embedInputs.length).toBe(callsBeforeSearch);
  });

  it('continues searching the active generation while a replacement is building', async () => {
    const config = await fixture();
    const embeddings = new SemanticEmbeddingProvider();
    const service = createSemanticCodeService(config, embeddings);
    const built = await service.buildIndex();
    expect(built.ok).toBe(true);
    if (!built.ok) return;

    const opened = SQLiteIndexStore.open(config.databasePath);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    const emptyReport: ExtractionReport = {
      repositoryRoot: built.value.generation.identity.repositoryRoot,
      scannedFileCount: 0,
      extractedFileCount: 0,
      chunkCount: 0,
      chunkerVersion: 'line-aware-v1',
      files: [],
      chunks: [],
      skippedFiles: [],
      warnings: [],
    };
    const building = opened.value.beginGeneration(
      built.value.generation.identity,
      emptyReport,
      '2026-08-14T18:00:00.000Z',
    );
    expect(building.ok).toBe(true);
    if (!building.ok) {
      opened.value.close();
      return;
    }

    try {
      await expect(service.indexStatus()).resolves.toMatchObject({
        ok: true,
        value: { state: 'building', activeGeneration: { id: built.value.generation.id } },
      });
      await expect(service.search('authentication behavior', { limit: 1 })).resolves.toMatchObject({
        ok: true,
        value: { generationId: built.value.generation.id, results: [{ path: 'src/auth.ts' }] },
      });
      await expect(service.search('save', { limit: 1 })).resolves.toMatchObject({
        ok: true,
        value: {
          generationId: built.value.generation.id,
          results: [{ path: 'src/database.ts', lexicalRank: 1 }],
        },
      });
    } finally {
      opened.value.failGeneration(
        building.value,
        new Error('test cleanup'),
        '2026-08-14T18:01:00.000Z',
      );
      opened.value.close();
    }
  });
});
