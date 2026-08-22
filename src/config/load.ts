import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { ZodError } from 'zod';
import { repositoryConfigSchema, runtimeConfigSchema, type RuntimeConfig } from './schema.js';

export interface LoadConfigOptions {
  env?: NodeJS.ProcessEnv;
  cwd?: string;
}

export class ConfigurationError extends Error {
  public constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ConfigurationError';
  }
}

function integerFromEnvironment(name: string, value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === '') return fallback;
  const parsed = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new ConfigurationError(`${name} must be a positive integer`);
  }
  return parsed;
}

function optionalIntegerFromEnvironment(
  name: string,
  value: string | undefined,
): number | undefined {
  if (value === undefined || value.trim() === '') return undefined;
  const parsed = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new ConfigurationError(`${name} must be a positive integer`);
  }
  return parsed;
}

function booleanFromEnvironment(
  name: string,
  value: string | undefined,
  fallback: boolean,
): boolean {
  if (value === undefined || value.trim() === '') return fallback;
  if (value === '1' || value.toLowerCase() === 'true') return true;
  if (value === '0' || value.toLowerCase() === 'false') return false;
  throw new ConfigurationError(`${name} must be true or false`);
}

function embeddingProfileFromEnvironment(env: NodeJS.ProcessEnv): unknown {
  const id = env.EMBEDDING_PROFILE ?? 'generic';
  const hasCustomPrefix =
    env.EMBEDDING_DOCUMENT_PREFIX !== undefined ||
    env.EMBEDDING_QUERY_PREFIX !== undefined ||
    env.EMBEDDING_DIAGNOSTIC_PREFIX !== undefined;
  if (id !== 'custom' && hasCustomPrefix) {
    throw new ConfigurationError('Custom embedding prefixes require EMBEDDING_PROFILE=custom');
  }
  if (id !== 'custom') return { id };
  return {
    id,
    documentPrefix: env.EMBEDDING_DOCUMENT_PREFIX,
    queryPrefix: env.EMBEDDING_QUERY_PREFIX,
    diagnosticPrefix: env.EMBEDDING_DIAGNOSTIC_PREFIX,
  };
}

async function readRepositoryConfig(root: string): Promise<unknown> {
  const configPath = path.join(root, 'semantic-code.json');
  try {
    return JSON.parse(await readFile(configPath, 'utf8')) as unknown;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {};
    if (error instanceof SyntaxError) {
      throw new ConfigurationError(`Invalid JSON in ${configPath}: ${error.message}`, {
        cause: error,
      });
    }
    throw new ConfigurationError(`Unable to read ${configPath}: ${String(error)}`, {
      cause: error,
    });
  }
}

export async function loadConfig(options: LoadConfigOptions = {}): Promise<RuntimeConfig> {
  const env = options.env ?? process.env;
  const cwd = path.resolve(options.cwd ?? process.cwd());
  const root = path.resolve(cwd, env.SEMANTIC_MCP_ROOT ?? '.');
  const repositoryInput = await readRepositoryConfig(root);
  const maximumBatchInputs = optionalIntegerFromEnvironment(
    'EMBEDDING_MAX_BATCH_INPUTS',
    env.EMBEDDING_MAX_BATCH_INPUTS,
  );
  const maximumInputTokens = optionalIntegerFromEnvironment(
    'EMBEDDING_MAX_INPUT_TOKENS',
    env.EMBEDDING_MAX_INPUT_TOKENS,
  );

  try {
    const repository = repositoryConfigSchema.parse(repositoryInput);
    return runtimeConfigSchema.parse({
      root,
      databasePath: path.resolve(root, env.SEMANTIC_MCP_DB ?? '.semantic-index/index.db'),
      embedding: {
        baseUrl: (env.EMBEDDING_BASE_URL ?? 'http://127.0.0.1:8081/v1').replace(/\/$/, ''),
        model: env.EMBEDDING_MODEL ?? 'embedding-model',
        ...(env.EMBEDDING_API_KEY ? { apiKey: env.EMBEDDING_API_KEY } : {}),
        batchSize: integerFromEnvironment('EMBEDDING_BATCH_SIZE', env.EMBEDDING_BATCH_SIZE, 8),
        ...(maximumBatchInputs === undefined ? {} : { maximumBatchInputs }),
        ...(maximumInputTokens === undefined ? {} : { maximumInputTokens }),
        adaptiveBatching: booleanFromEnvironment(
          'EMBEDDING_ADAPTIVE_BATCHING',
          env.EMBEDDING_ADAPTIVE_BATCHING,
          true,
        ),
        profile: embeddingProfileFromEnvironment(env),
        timeoutMs: integerFromEnvironment(
          'EMBEDDING_TIMEOUT_MS',
          env.EMBEDDING_TIMEOUT_MS,
          120_000,
        ),
        maximumRetries: 2,
      },
      maximumFileBytes: integerFromEnvironment(
        'SEMANTIC_MAX_FILE_BYTES',
        env.SEMANTIC_MAX_FILE_BYTES,
        1_048_576,
      ),
      logLevel: env.SEMANTIC_LOG_LEVEL ?? 'info',
      repository,
    });
  } catch (error) {
    if (error instanceof ConfigurationError) throw error;
    if (error instanceof ZodError) {
      const details = error.issues
        .map((issue) => `${issue.path.join('.') || 'configuration'}: ${issue.message}`)
        .join('; ');
      throw new ConfigurationError(`Invalid semantic-code-mcp configuration: ${details}`, {
        cause: error,
      });
    }
    throw error;
  }
}
