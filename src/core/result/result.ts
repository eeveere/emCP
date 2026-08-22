import { asError, sanitizeError, sanitizeJsonValue } from './errors.js';
import type { AsyncResult, Failure, JsonValue, Result, SerializedError, Success } from './types.js';

export function ok<T>(value: T): Success<T> {
  const result = { ok: true, value } as Success<T>;
  Object.defineProperty(result, 'toJSON', {
    value: (): { ok: true; value: JsonValue } => ({
      ok: true,
      value: sanitizeJsonValue(value),
    }),
  });
  return result;
}

export function err<E>(error: E): Failure<E> {
  const result = { ok: false, error } as Failure<E>;
  Object.defineProperty(result, 'toJSON', {
    value: (): { ok: false; error: SerializedError } => ({
      ok: false,
      error: sanitizeError(error),
    }),
  });
  return result;
}

export function failure(error: unknown): Failure<Error> {
  return err(asError(error));
}

export function isOk<T, E>(result: Result<T, E>): result is Success<T> {
  return result.ok;
}

export function isErr<T, E>(result: Result<T, E>): result is Failure<E> {
  return !result.ok;
}

export function mapResult<T, U, E>(result: Result<T, E>, transform: (value: T) => U): Result<U, E> {
  return result.ok ? ok(transform(result.value)) : result;
}

export function mapError<T, E, F>(result: Result<T, E>, transform: (error: E) => F): Result<T, F> {
  return result.ok ? result : err(transform(result.error));
}

export function flatMapResult<T, U, E>(
  result: Result<T, E>,
  transform: (value: T) => Result<U, E>,
): Result<U, E> {
  return result.ok ? transform(result.value) : result;
}

export function unwrapResult<T, E>(result: Result<T, E>): T {
  if (result.ok) return result.value;
  throw asError(result.error);
}

export async function tryAsync<T>(operation: () => Promise<T>): AsyncResult<T> {
  try {
    return ok(await operation());
  } catch (error) {
    return failure(error);
  }
}

export function tryResult<T>(operation: () => T): Result<T> {
  try {
    return ok(operation());
  } catch (error) {
    return failure(error);
  }
}
