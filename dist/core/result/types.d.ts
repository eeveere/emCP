export type JsonPrimitive = boolean | null | number | string;
export type JsonValue = JsonPrimitive | JsonValue[] | SerializedError | {
    [key: string]: JsonValue;
};
export interface SerializedError {
    name: string;
    message: string;
    code?: string;
    details?: JsonValue;
    cause?: SerializedError;
    stack?: string;
}
export interface Success<T> {
    readonly ok: true;
    readonly value: T;
    toJSON(): {
        ok: true;
        value: JsonValue;
    };
}
export interface Failure<E> {
    readonly ok: false;
    readonly error: E;
    toJSON(): {
        ok: false;
        error: SerializedError;
    };
}
export type Result<T, E = Error> = Success<T> | Failure<E>;
export type AsyncResult<T, E = Error> = Promise<Result<T, E>>;
//# sourceMappingURL=types.d.ts.map