import { afterEach, describe, expect, it } from 'vitest';
import { OpenAICompatibleEmbeddingProvider } from '../../src/core/index.js';
import {
  startFakeEmbeddingServer,
  type FakeEmbeddingServer,
} from '../helpers/fake-embedding-server.js';

const servers: FakeEmbeddingServer[] = [];
afterEach(async () => Promise.all(servers.splice(0).map((server) => server.close())));

describe('OpenAICompatibleEmbeddingProvider', () => {
  it('batches requests, keeps input order, and omits authorization by default', async () => {
    const server = await startFakeEmbeddingServer({ dimensions: 3 });
    servers.push(server);
    const provider = new OpenAICompatibleEmbeddingProvider({
      baseUrl: server.baseUrl,
      model: 'fake-model',
      batchSize: 2,
      maximumRetries: 0,
    });

    const vectors = await provider.embed(['a', 'bb', 'ccc']);
    expect(vectors).toHaveLength(3);
    expect(server.requests).toHaveLength(2);
    expect(server.requests[0]?.headers.authorization).toBeUndefined();
    expect(server.requests[0]?.body).toEqual({ model: 'fake-model', input: ['a', 'bb'] });
    expect(vectors[0]).toEqual([0.02, 0.03, 0.04]);
    expect(vectors[1]).toEqual([0.03, 0.04, 0.05]);
  });

  it('uses an optional bearer token without exposing it in identity', async () => {
    const server = await startFakeEmbeddingServer();
    servers.push(server);
    const provider = new OpenAICompatibleEmbeddingProvider({
      baseUrl: server.baseUrl,
      model: 'fake-model',
      apiKey: 'top-secret',
      maximumRetries: 0,
    });
    const identity = await provider.identify();
    expect(server.requests[0]?.headers.authorization).toBe('Bearer top-secret');
    expect(JSON.stringify(identity)).not.toContain('top-secret');
    expect(identity.dimensions).toBe(4);
  });

  it('describes its configured endpoint without a request or the token', async () => {
    const server = await startFakeEmbeddingServer();
    servers.push(server);
    const provider = new OpenAICompatibleEmbeddingProvider({
      baseUrl: server.baseUrl,
      model: 'fake-model',
      apiKey: 'top-secret',
      maximumRetries: 0,
    });
    const description = provider.describe();
    expect(description).toEqual({
      provider: 'openai-compatible',
      baseUrl: server.baseUrl,
      model: 'fake-model',
    });
    expect(server.requests).toHaveLength(0);
    expect(JSON.stringify(description)).not.toContain('top-secret');
  });

  it('retries bounded transient failures', async () => {
    const server = await startFakeEmbeddingServer({ failuresBeforeSuccess: 2 });
    servers.push(server);
    const provider = new OpenAICompatibleEmbeddingProvider({
      baseUrl: server.baseUrl,
      model: 'fake-model',
      maximumRetries: 2,
      retryBaseDelayMs: 1,
    });
    await expect(provider.embed(['hello'])).resolves.toHaveLength(1);
    expect(server.requests).toHaveLength(3);
  });

  it('enforces timeouts and cancellation', async () => {
    const server = await startFakeEmbeddingServer({ delayMs: 100 });
    servers.push(server);
    const timed = new OpenAICompatibleEmbeddingProvider({
      baseUrl: server.baseUrl,
      model: 'fake-model',
      timeoutMs: 10,
      maximumRetries: 0,
    });
    await expect(timed.embed(['hello'])).rejects.toMatchObject({
      code: 'timeout',
    });

    const controller = new AbortController();
    const cancelled = new OpenAICompatibleEmbeddingProvider({
      baseUrl: server.baseUrl,
      model: 'fake-model',
      timeoutMs: 1_000,
      maximumRetries: 0,
    });
    const request = cancelled.embed(['hello'], controller.signal);
    controller.abort();
    await expect(request).rejects.toMatchObject({ code: 'aborted' });
  });

  it('rejects malformed responses without retrying them', async () => {
    const server = await startFakeEmbeddingServer({
      responseFactory: () => ({ data: [{ index: 0, embedding: [1, null] }] }),
    });
    servers.push(server);
    const provider = new OpenAICompatibleEmbeddingProvider({
      baseUrl: server.baseUrl,
      model: 'fake-model',
      maximumRetries: 2,
      retryBaseDelayMs: 1,
    });
    await expect(provider.embed(['hello'])).rejects.toMatchObject({
      code: 'malformed-response',
    });
    expect(server.requests).toHaveLength(1);
  });

  it('splits recognized aggregate-capacity failures deterministically and preserves order', async () => {
    const server = await startFakeEmbeddingServer({
      dimensions: 2,
      failureFactory: (input) =>
        input.length > 2
          ? {
              status: 400,
              body: {
                error: {
                  code: 400,
                  message:
                    'input is too large to process; increase the physical batch size (current batch size: 512)',
                },
              },
            }
          : undefined,
    });
    servers.push(server);
    const provider = new OpenAICompatibleEmbeddingProvider({
      baseUrl: server.baseUrl,
      model: 'fake-model',
      batchSize: 8,
      maximumRetries: 0,
    });

    const vectors = await provider.embed(['a', 'bb', 'ccc', 'dddd', 'eeeee']);
    expect(vectors).toEqual([
      [0.02, 0.03],
      [0.03, 0.04],
      [0.04, 0.05],
      [0.05, 0.06],
      [0.06, 0.07],
    ]);
    expect(
      server.requests.map((request) => (request.body as { input: string[] }).input.length),
    ).toEqual([5, 3, 2, 1, 2]);
    expect(provider.diagnostics()).toMatchObject({
      lastAdaptiveSplitCount: 2,
      lastSuccessfulBatchSizes: [2, 1, 2],
    });
  });

  it('does not split when adaptation is disabled', async () => {
    const server = await startFakeEmbeddingServer({
      failureFactory: () => ({
        status: 400,
        body: { error: { message: 'physical batch size is too small' } },
      }),
    });
    servers.push(server);
    const provider = new OpenAICompatibleEmbeddingProvider({
      baseUrl: server.baseUrl,
      model: 'fake-model',
      adaptiveBatching: false,
      maximumRetries: 2,
    });
    await expect(provider.embed(['one', 'two'])).rejects.toMatchObject({
      code: 'batch-capacity',
    });
    expect(server.requests).toHaveLength(1);
  });

  it('rejects inconsistent dimensions across successful adaptive sub-batches', async () => {
    const server = await startFakeEmbeddingServer({
      failureFactory: (input) =>
        input.length > 1
          ? { status: 400, body: { error: { message: 'physical batch size' } } }
          : undefined,
      responseFactory: (_input, requestNumber) => ({
        data: [
          {
            index: 0,
            embedding: requestNumber === 2 ? [1, 0] : [1, 0, 0],
          },
        ],
      }),
    });
    servers.push(server);
    const provider = new OpenAICompatibleEmbeddingProvider({
      baseUrl: server.baseUrl,
      model: 'fake-model',
      maximumRetries: 0,
    });
    await expect(provider.embed(['one', 'two'])).rejects.toMatchObject({
      code: 'malformed-response',
    });
  });

  it('isolates a context-overflowing input once and returns safe typed details', async () => {
    const secret = 'repository-source-must-not-leak';
    const server = await startFakeEmbeddingServer({
      failureFactory: (input) =>
        input.includes('oversized')
          ? {
              status: 400,
              body: {
                error: {
                  code: secret,
                  type: secret,
                  message: `${secret}: input is larger than the max context size`,
                  n_prompt_tokens: 3297,
                  n_ctx: 2048,
                },
              },
            }
          : undefined,
    });
    servers.push(server);
    const provider = new OpenAICompatibleEmbeddingProvider({
      baseUrl: server.baseUrl,
      model: 'fake-model',
      batchSize: 8,
      maximumRetries: 2,
    });

    let failure: unknown;
    try {
      await provider.embed(['valid', 'oversized']);
    } catch (error) {
      failure = error;
    }
    expect(failure).toMatchObject({
      code: 'input-too-large',
      details: { status: 400, inputCount: 1, promptTokens: 3297, contextTokens: 2048 },
    });
    expect(JSON.stringify(failure)).not.toContain(secret);
    expect(server.requests).toHaveLength(3);
  });

  it('never adapts or retries authentication failures', async () => {
    const server = await startFakeEmbeddingServer({
      failureFactory: () => ({
        status: 401,
        body: { error: { message: 'invalid key super-secret' } },
      }),
    });
    servers.push(server);
    const provider = new OpenAICompatibleEmbeddingProvider({
      baseUrl: server.baseUrl,
      model: 'fake-model',
      apiKey: 'super-secret',
      maximumRetries: 2,
    });
    let failure: unknown;
    try {
      await provider.embed(['one', 'two']);
    } catch (error) {
      failure = error;
    }
    expect(failure).toMatchObject({ code: 'authentication' });
    expect(JSON.stringify(failure)).not.toContain('super-secret');
    expect(server.requests).toHaveLength(1);
  });

  it('stops before adaptive retries when cancellation wins', async () => {
    const controller = new AbortController();
    let calls = 0;
    const provider = new OpenAICompatibleEmbeddingProvider({
      baseUrl: 'http://127.0.0.1:8081/v1',
      model: 'fake-model',
      maximumRetries: 0,
      fetch: () => {
        calls += 1;
        controller.abort();
        return Promise.resolve(
          new Response(JSON.stringify({ error: { message: 'physical batch size' } }), {
            status: 400,
          }),
        );
      },
    });
    await expect(provider.embed(['one', 'two'], controller.signal)).rejects.toMatchObject({
      code: 'aborted',
    });
    expect(calls).toBe(1);
  });

  it('enforces declared input and batch limits before or during transport', async () => {
    const server = await startFakeEmbeddingServer();
    servers.push(server);
    const provider = new OpenAICompatibleEmbeddingProvider({
      baseUrl: server.baseUrl,
      model: 'fake-model',
      batchSize: 8,
      maximumBatchInputs: 2,
      maximumInputTokens: 3,
      maximumRetries: 0,
    });
    await expect(provider.embed(['one two three four'])).rejects.toMatchObject({
      code: 'input-too-large',
      details: { maximumInputTokens: 3 },
    });
    expect(server.requests).toHaveLength(0);

    await provider.embed(['a', 'b', 'c']);
    expect(server.requests.map((request) => (request.body as { input: string[] }).input)).toEqual([
      ['a', 'b'],
      ['c'],
    ]);
    expect(provider.diagnostics()).toMatchObject({ effectiveBatchSize: 2 });
  });
});
