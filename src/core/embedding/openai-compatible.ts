import { setTimeout as delay } from 'node:timers/promises';
import { EmbeddingError } from './errors.js';
import type {
  EmbeddingEndpointDescription,
  EmbeddingIdentity,
  EmbeddingProvider,
  EmbeddingProviderDiagnostics,
  OpenAICompatibleEmbeddingOptions,
} from './types.js';
import { validateEmbeddingResponse } from './validation.js';

interface RequiredOptions {
  baseUrl: string;
  model: string;
  apiKey?: string;
  batchSize: number;
  effectiveBatchSize: number;
  maximumInputTokens?: number;
  adaptiveBatching: boolean;
  timeoutMs: number;
  maximumRetries: number;
  retryBaseDelayMs: number;
  fetch: typeof globalThis.fetch;
}

function validateOptions(input: OpenAICompatibleEmbeddingOptions): RequiredOptions {
  let baseUrl: URL;
  try {
    baseUrl = new URL(input.baseUrl.replace(/\/$/, ''));
  } catch (error) {
    throw new EmbeddingError(`Invalid embedding base URL: ${input.baseUrl}`, 'configuration', {
      cause: error,
    });
  }
  if (!['http:', 'https:'].includes(baseUrl.protocol)) {
    throw new EmbeddingError('Embedding base URL must use http or https', 'configuration');
  }
  if (baseUrl.username || baseUrl.password) {
    throw new EmbeddingError('Embedding base URL must not contain credentials', 'configuration');
  }
  if (input.model.trim() === '') {
    throw new EmbeddingError('Embedding model must not be empty', 'configuration');
  }
  const batchSize = input.batchSize ?? 8;
  const timeoutMs = input.timeoutMs ?? 120_000;
  const maximumRetries = input.maximumRetries ?? 2;
  const maximumBatchInputs = input.maximumBatchInputs ?? batchSize;
  if (!Number.isInteger(batchSize) || batchSize <= 0) {
    throw new EmbeddingError('Embedding batch size must be a positive integer', 'configuration');
  }
  if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) {
    throw new EmbeddingError('Embedding timeout must be a positive integer', 'configuration');
  }
  if (!Number.isInteger(maximumBatchInputs) || maximumBatchInputs <= 0) {
    throw new EmbeddingError(
      'Embedding maximum batch inputs must be a positive integer',
      'configuration',
    );
  }
  if (
    input.maximumInputTokens !== undefined &&
    (!Number.isInteger(input.maximumInputTokens) || input.maximumInputTokens <= 0)
  ) {
    throw new EmbeddingError(
      'Embedding maximum input tokens must be a positive integer',
      'configuration',
    );
  }
  return {
    baseUrl: baseUrl.toString().replace(/\/$/, ''),
    model: input.model,
    ...(input.apiKey ? { apiKey: input.apiKey } : {}),
    batchSize,
    effectiveBatchSize: Math.min(batchSize, maximumBatchInputs),
    ...(input.maximumInputTokens === undefined
      ? {}
      : { maximumInputTokens: input.maximumInputTokens }),
    adaptiveBatching: input.adaptiveBatching ?? true,
    timeoutMs,
    maximumRetries,
    retryBaseDelayMs: input.retryBaseDelayMs ?? 100,
    fetch: input.fetch ?? globalThis.fetch,
  };
}

function isTransientStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

interface EndpointFailure {
  code?: string;
  message?: string;
  type?: string;
  promptTokens?: number;
  contextTokens?: number;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : undefined;
}

function endpointFailure(body: string): EndpointFailure {
  try {
    const payload = record(JSON.parse(body) as unknown);
    const error = record(payload?.error) ?? payload;
    if (!error) return {};
    const stringValue = (key: string): string | undefined =>
      typeof error[key] === 'string' ? error[key] : undefined;
    const numberValue = (key: string): number | undefined =>
      typeof error[key] === 'number' && Number.isFinite(error[key]) ? error[key] : undefined;
    const code = stringValue('code');
    const message = stringValue('message');
    const type = stringValue('type');
    const promptTokens = numberValue('n_prompt_tokens');
    const contextTokens = numberValue('n_ctx');
    return {
      ...(code === undefined ? {} : { code }),
      ...(message === undefined ? {} : { message }),
      ...(type === undefined ? {} : { type }),
      ...(promptTokens === undefined ? {} : { promptTokens }),
      ...(contextTokens === undefined ? {} : { contextTokens }),
    };
  } catch {
    return {};
  }
}

function endpointError(status: number, body: string, inputCount: number): EmbeddingError {
  const failure = endpointFailure(body);
  const classification =
    `${failure.code ?? ''} ${failure.type ?? ''} ${failure.message ?? ''}`.toLowerCase();
  const details: Record<string, number | string> = { status, inputCount };
  if (failure.promptTokens !== undefined) details.promptTokens = failure.promptTokens;
  if (failure.contextTokens !== undefined) details.contextTokens = failure.contextTokens;

  if (status === 401 || status === 403) {
    return new EmbeddingError(
      `Embedding endpoint rejected authentication with HTTP ${status}`,
      'authentication',
      undefined,
      details,
    );
  }
  if (
    classification.includes('exceed_context_size') ||
    classification.includes('max context') ||
    classification.includes('context size') ||
    classification.includes('context length')
  ) {
    const counts =
      failure.promptTokens === undefined || failure.contextTokens === undefined
        ? ''
        : ` (${failure.promptTokens} tokens; limit ${failure.contextTokens})`;
    return new EmbeddingError(
      `Embedding input exceeds the endpoint context limit${counts}`,
      'input-too-large',
      undefined,
      details,
    );
  }
  if (
    classification.includes('physical batch') ||
    classification.includes('batch size') ||
    classification.includes('batch capacity') ||
    classification.includes('too large to process')
  ) {
    return new EmbeddingError(
      'Embedding request exceeds the endpoint batch capacity',
      'batch-capacity',
      undefined,
      details,
    );
  }
  return new EmbeddingError(
    isTransientStatus(status)
      ? `Embedding endpoint returned transient HTTP ${status}`
      : `Embedding endpoint rejected the request with HTTP ${status}`,
    isTransientStatus(status) ? 'http' : 'configuration',
    undefined,
    details,
  );
}

const TOKEN_PATTERN = /[\p{L}\p{N}_]+|[^\s]/gu;

function estimatedTokenCount(input: string): number {
  let count = 0;
  const matches = input.matchAll(TOKEN_PATTERN);
  while (!matches.next().done) count += 1;
  return count;
}

export class OpenAICompatibleEmbeddingProvider implements EmbeddingProvider {
  private readonly options: RequiredOptions;
  private dimensions?: number;
  private totalAdaptiveSplitCount = 0;
  private lastAdaptiveSplitCount = 0;
  private lastSuccessfulBatchSizes: number[] = [];

  public constructor(options: OpenAICompatibleEmbeddingOptions) {
    this.options = validateOptions(options);
  }

  public describe(): EmbeddingEndpointDescription {
    return {
      provider: 'openai-compatible',
      baseUrl: this.options.baseUrl,
      model: this.options.model,
    };
  }

  public async identify(
    signal?: AbortSignal,
    diagnosticInput = 'semantic-code-mcp dimension probe',
  ): Promise<EmbeddingIdentity> {
    const [vector] = await this.embed([diagnosticInput], signal);
    if (!vector)
      throw new EmbeddingError('Dimension probe returned no vector', 'malformed-response');
    return { ...this.describe(), dimensions: vector.length };
  }

  public async embed(inputs: string[], signal?: AbortSignal): Promise<number[][]> {
    this.lastAdaptiveSplitCount = 0;
    this.lastSuccessfulBatchSizes = [];
    if (inputs.length === 0) return [];
    if (inputs.some((input) => typeof input !== 'string' || input.trim() === '')) {
      throw new EmbeddingError('Embedding inputs must not be empty', 'configuration');
    }
    if (this.options.maximumInputTokens !== undefined) {
      for (const input of inputs) {
        const tokenCount = estimatedTokenCount(input);
        if (tokenCount > this.options.maximumInputTokens) {
          throw new EmbeddingError(
            `Embedding input exceeds the configured estimated token limit (${tokenCount} tokens; limit ${this.options.maximumInputTokens})`,
            'input-too-large',
            undefined,
            { estimatedTokens: tokenCount, maximumInputTokens: this.options.maximumInputTokens },
          );
        }
      }
    }

    const output: number[][] = [];
    for (let offset = 0; offset < inputs.length; offset += this.options.effectiveBatchSize) {
      signal?.throwIfAborted();
      const batch = inputs.slice(offset, offset + this.options.effectiveBatchSize);
      output.push(...(await this.requestAdaptiveBatch(batch, signal)));
    }
    const dimensions = output[0]?.length;
    if (dimensions !== undefined) {
      if (output.some((vector) => vector.length !== dimensions)) {
        throw new EmbeddingError(
          'Embedding response batches have inconsistent dimensions',
          'malformed-response',
        );
      }
      if (this.dimensions !== undefined && this.dimensions !== dimensions) {
        throw new EmbeddingError(
          `Embedding dimensions changed from ${this.dimensions} to ${dimensions}`,
          'malformed-response',
        );
      }
      this.dimensions = dimensions;
    }
    return output;
  }

  public diagnostics(): EmbeddingProviderDiagnostics {
    return Object.freeze({
      configuredBatchSize: this.options.batchSize,
      effectiveBatchSize: this.options.effectiveBatchSize,
      adaptiveBatching: this.options.adaptiveBatching,
      totalAdaptiveSplitCount: this.totalAdaptiveSplitCount,
      lastAdaptiveSplitCount: this.lastAdaptiveSplitCount,
      lastSuccessfulBatchSizes: Object.freeze([...this.lastSuccessfulBatchSizes]),
    });
  }

  private async requestAdaptiveBatch(inputs: string[], signal?: AbortSignal): Promise<number[][]> {
    if (signal?.aborted) {
      throw new EmbeddingError('Embedding request was cancelled', 'aborted');
    }
    try {
      const vectors = await this.requestBatch(inputs, signal);
      this.lastSuccessfulBatchSizes.push(inputs.length);
      return vectors;
    } catch (error) {
      if (signal?.aborted) {
        throw new EmbeddingError('Embedding request was cancelled', 'aborted', { cause: error });
      }
      const canSplit =
        this.options.adaptiveBatching &&
        inputs.length > 1 &&
        error instanceof EmbeddingError &&
        (error.code === 'batch-capacity' || error.code === 'input-too-large');
      if (!canSplit) throw error;
      this.totalAdaptiveSplitCount += 1;
      this.lastAdaptiveSplitCount += 1;
      const midpoint = Math.ceil(inputs.length / 2);
      const left = await this.requestAdaptiveBatch(inputs.slice(0, midpoint), signal);
      const right = await this.requestAdaptiveBatch(inputs.slice(midpoint), signal);
      return [...left, ...right];
    }
  }

  private async requestBatch(inputs: string[], signal?: AbortSignal): Promise<number[][]> {
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await this.requestOnce(inputs, signal);
      } catch (error) {
        const canRetry =
          error instanceof EmbeddingError &&
          (error.code === 'unreachable' || error.code === 'timeout' || error.code === 'http') &&
          attempt < this.options.maximumRetries &&
          !signal?.aborted;
        if (!canRetry) throw error;
        await delay(this.options.retryBaseDelayMs * 2 ** attempt, undefined, { signal });
      }
    }
  }

  private async requestOnce(inputs: string[], signal?: AbortSignal): Promise<number[][]> {
    const timeoutController = new AbortController();
    const timeout = setTimeout(() => timeoutController.abort(), this.options.timeoutMs);
    const combinedSignal = AbortSignal.any(
      signal ? [signal, timeoutController.signal] : [timeoutController.signal],
    );
    try {
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (this.options.apiKey) headers.authorization = `Bearer ${this.options.apiKey}`;
      const response = await this.options.fetch(`${this.options.baseUrl}/embeddings`, {
        method: 'POST',
        headers,
        body: JSON.stringify({ model: this.options.model, input: inputs }),
        signal: combinedSignal,
      });
      if (!response.ok) {
        throw endpointError(
          response.status,
          (await response.text()).slice(0, 4_096),
          inputs.length,
        );
      }
      return validateEmbeddingResponse(await response.json(), inputs.length);
    } catch (error) {
      if (error instanceof EmbeddingError) throw error;
      if (signal?.aborted) {
        throw new EmbeddingError('Embedding request was cancelled', 'aborted', { cause: error });
      }
      if (timeoutController.signal.aborted) {
        throw new EmbeddingError(
          `Embedding request timed out after ${this.options.timeoutMs}ms`,
          'timeout',
          { cause: error },
        );
      }
      throw new EmbeddingError(
        `Embedding endpoint at ${this.options.baseUrl} is unreachable: ${error instanceof Error ? error.message : String(error)}`,
        'unreachable',
        { cause: error },
      );
    } finally {
      clearTimeout(timeout);
    }
  }
}
