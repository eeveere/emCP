import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConfigurationError, loadConfig } from '../../src/config/index.js';

describe('loadConfig', () => {
  it('loads safe defaults and resolves paths', async () => {
    const cwd = path.resolve('tests/fixtures');
    const config = await loadConfig({ cwd, env: {} });
    expect(config.root).toBe(cwd);
    expect(config.databasePath).toBe(path.join(cwd, '.semantic-index', 'index.db'));
    expect(config.embedding.baseUrl).toBe('http://127.0.0.1:8081/v1');
    expect(config.embedding.profile).toEqual({ id: 'generic' });
    expect(config.embedding.adaptiveBatching).toBe(true);
    expect(config.repository.exclude).toContain('.env');
    expect(config.repository.exclude).toContain('*.key');
  });

  it('reports actionable invalid environment values', async () => {
    await expect(loadConfig({ env: { EMBEDDING_BATCH_SIZE: 'zero' } })).rejects.toThrow(
      new ConfigurationError('EMBEDDING_BATCH_SIZE must be a positive integer'),
    );
  });

  it('rejects non-http embedding URLs', async () => {
    await expect(
      loadConfig({ env: { EMBEDDING_BASE_URL: 'file:///private/model', EMBEDDING_MODEL: 'x' } }),
    ).rejects.toThrow(/must use http or https/);
  });

  it('rejects credentials embedded in the endpoint URL', async () => {
    await expect(
      loadConfig({
        env: { EMBEDDING_BASE_URL: 'https://user:secret@example.test/v1', EMBEDDING_MODEL: 'x' },
      }),
    ).rejects.toThrow(/must not contain credentials/);
  });

  it('loads explicit profiles and declared endpoint capabilities', async () => {
    const nomic = await loadConfig({
      env: {
        EMBEDDING_PROFILE: 'nomic-v1.5',
        EMBEDDING_MAX_BATCH_INPUTS: '4',
        EMBEDDING_MAX_INPUT_TOKENS: '2048',
        EMBEDDING_ADAPTIVE_BATCHING: 'false',
      },
    });
    expect(nomic.embedding).toMatchObject({
      profile: { id: 'nomic-v1.5' },
      maximumBatchInputs: 4,
      maximumInputTokens: 2048,
      adaptiveBatching: false,
    });

    const custom = await loadConfig({
      env: {
        EMBEDDING_PROFILE: 'custom',
        EMBEDDING_DOCUMENT_PREFIX: 'doc: ',
        EMBEDDING_QUERY_PREFIX: 'query: ',
        EMBEDDING_DIAGNOSTIC_PREFIX: 'probe: ',
      },
    });
    expect(custom.embedding.profile).toEqual({
      id: 'custom',
      documentPrefix: 'doc: ',
      queryPrefix: 'query: ',
      diagnosticPrefix: 'probe: ',
    });
  });

  it('rejects unknown, incomplete, ambiguous, and unsafe profile settings', async () => {
    await expect(loadConfig({ env: { EMBEDDING_PROFILE: 'automatic' } })).rejects.toThrow(
      /Invalid discriminator value|Invalid input/,
    );
    await expect(
      loadConfig({
        env: { EMBEDDING_PROFILE: 'custom', EMBEDDING_DOCUMENT_PREFIX: 'doc: ' },
      }),
    ).rejects.toThrow(/embedding\.profile/);
    await expect(
      loadConfig({ env: { EMBEDDING_PROFILE: 'generic', EMBEDDING_QUERY_PREFIX: 'query: ' } }),
    ).rejects.toThrow(/require EMBEDDING_PROFILE=custom/);
    await expect(loadConfig({ env: { EMBEDDING_ADAPTIVE_BATCHING: 'sometimes' } })).rejects.toThrow(
      /must be true or false/,
    );
    await expect(loadConfig({ env: { EMBEDDING_MAX_BATCH_INPUTS: '0' } })).rejects.toThrow(
      /positive integer/,
    );
  });
});
