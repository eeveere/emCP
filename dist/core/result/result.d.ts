import type { AsyncResult, Failure, Result, Success } from './types.js';
export declare function ok<T>(value: T): Success<T>;
export declare function err<E>(error: E): Failure<E>;
export declare function failure(error: unknown): Failure<Error>;
export declare function isOk<T, E>(result: Result<T, E>): result is Success<T>;
export declare function isErr<T, E>(result: Result<T, E>): result is Failure<E>;
export declare function mapResult<T, U, E>(result: Result<T, E>, transform: (value: T) => U): Result<U, E>;
export declare function mapError<T, E, F>(result: Result<T, E>, transform: (error: E) => F): Result<T, F>;
export declare function flatMapResult<T, U, E>(result: Result<T, E>, transform: (value: T) => Result<U, E>): Result<U, E>;
export declare function unwrapResult<T, E>(result: Result<T, E>): T;
export declare function tryAsync<T>(operation: () => Promise<T>): AsyncResult<T>;
export declare function tryResult<T>(operation: () => T): Result<T>;
//# sourceMappingURL=result.d.ts.map