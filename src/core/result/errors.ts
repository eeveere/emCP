import type { JsonValue, SerializedError } from './types.js';

export interface ErrorSanitizationOptions {
  includeCause?: boolean;
  includeStack?: boolean;
  maximumDepth?: number;
  maximumStringLength?: number;
}

const REDACTED = '[redacted]';
const CIRCULAR = '[circular]';
const TRUNCATED = '[truncated]';
const SENSITIVE_KEY = /(?:api[-_]?key|authorization|cookie|credential|password|secret|token)/i;
const TOKEN_METADATA_KEY =
  /(?:token[-_]?(?:budget|count|length|limit)|(?:cached|completion|estimated|input|maximum|minimum|output|overlap|prompt|target|total)[-_]?tokens?)$/i;

interface RequiredSanitizationOptions {
  includeCause: boolean;
  includeStack: boolean;
  maximumDepth: number;
  maximumStringLength: number;
}

function requiredOptions(options: ErrorSanitizationOptions): RequiredSanitizationOptions {
  return {
    includeCause: options.includeCause ?? false,
    includeStack: options.includeStack ?? false,
    maximumDepth: options.maximumDepth ?? 5,
    maximumStringLength: options.maximumStringLength ?? 8_192,
  };
}

function boundedString(value: unknown, maximumLength: number): string {
  let output: string;
  try {
    output = typeof value === 'string' ? value : String(value);
  } catch {
    output = '[unprintable]';
  }
  if (output.length <= maximumLength) return output;
  return `${output.slice(0, maximumLength)}${TRUNCATED}`;
}

function errorProperty(error: Error, key: string): unknown {
  try {
    return (error as unknown as Record<string, unknown>)[key];
  } catch {
    return undefined;
  }
}

function isError(value: unknown): value is Error {
  try {
    return value instanceof Error;
  } catch {
    return false;
  }
}

function isSensitiveKey(key: string, value: unknown): boolean {
  const isNumericMetadata =
    TOKEN_METADATA_KEY.test(key) && (typeof value === 'number' || typeof value === 'bigint');
  return SENSITIVE_KEY.test(key) && !isNumericMetadata;
}

function sanitizeValue(
  value: unknown,
  options: RequiredSanitizationOptions,
  seen: WeakSet<object>,
  depth: number,
): JsonValue {
  if (value === null || typeof value === 'boolean') return value;
  if (typeof value === 'string') return boundedString(value, options.maximumStringLength);
  if (typeof value === 'number') return Number.isFinite(value) ? value : String(value);
  if (typeof value === 'bigint' || typeof value === 'symbol' || typeof value === 'function') {
    return boundedString(value, options.maximumStringLength);
  }
  if (typeof value === 'undefined') return 'undefined';
  if (depth >= options.maximumDepth) return TRUNCATED;
  if (isError(value)) return sanitizeErrorInternal(value, options, seen, depth + 1);
  if (typeof value !== 'object') return boundedString(value, options.maximumStringLength);
  if (seen.has(value)) return CIRCULAR;
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((entry) => sanitizeValue(entry, options, seen, depth + 1));
    }
    const output: Record<string, JsonValue> = Object.create(null) as Record<string, JsonValue>;
    for (const [key, entry] of Object.entries(value)) {
      output[key] = isSensitiveKey(key, entry)
        ? REDACTED
        : sanitizeValue(entry, options, seen, depth + 1);
    }
    return output;
  } catch {
    return '[unreadable]';
  } finally {
    seen.delete(value);
  }
}

function sanitizeErrorInternal(
  input: unknown,
  options: RequiredSanitizationOptions,
  seen: WeakSet<object>,
  depth: number,
): SerializedError {
  if (!isError(input)) {
    return {
      name: 'Error',
      message: boundedString(input, options.maximumStringLength),
    };
  }
  if (seen.has(input)) return { name: 'Error', message: CIRCULAR };
  seen.add(input);
  try {
    const name = errorProperty(input, 'name');
    const message = errorProperty(input, 'message');
    const serialized: SerializedError = {
      name: boundedString(name ?? 'Error', 256),
      message: boundedString(message, options.maximumStringLength),
    };
    const code = errorProperty(input, 'code');
    if (typeof code === 'string' || typeof code === 'number') {
      serialized.code = boundedString(code, 256);
    }
    const details = errorProperty(input, 'details');
    if (details !== undefined) {
      serialized.details = sanitizeValue(details, options, seen, depth + 1);
    }
    if (options.includeCause && depth < options.maximumDepth) {
      const cause = errorProperty(input, 'cause');
      if (cause !== undefined) {
        serialized.cause = sanitizeErrorInternal(cause, options, seen, depth + 1);
      }
    }
    const stack = errorProperty(input, 'stack');
    if (options.includeStack && stack) {
      serialized.stack = boundedString(stack, options.maximumStringLength);
    }
    return serialized;
  } finally {
    seen.delete(input);
  }
}

export function sanitizeError(
  error: unknown,
  options: ErrorSanitizationOptions = {},
): SerializedError {
  return sanitizeErrorInternal(error, requiredOptions(options), new WeakSet<object>(), 0);
}

export function sanitizeJsonValue(
  value: unknown,
  options: ErrorSanitizationOptions = {},
): JsonValue {
  return sanitizeValue(value, requiredOptions(options), new WeakSet<object>(), 0);
}

export function asError(error: unknown): Error {
  if (isError(error)) return error;
  return new Error(boundedString(error, 8_192));
}

export class ApplicationError extends Error {
  public constructor(
    message: string,
    public readonly code: string,
    public readonly details?: JsonValue,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'ApplicationError';
  }

  public toJSON(): SerializedError {
    return sanitizeError(this);
  }
}
