import { asError, sanitizeError, sanitizeJsonValue } from './errors.js';
export function ok(value) {
    const result = { ok: true, value };
    Object.defineProperty(result, 'toJSON', {
        value: () => ({
            ok: true,
            value: sanitizeJsonValue(value),
        }),
    });
    return result;
}
export function err(error) {
    const result = { ok: false, error };
    Object.defineProperty(result, 'toJSON', {
        value: () => ({
            ok: false,
            error: sanitizeError(error),
        }),
    });
    return result;
}
export function failure(error) {
    return err(asError(error));
}
export function isOk(result) {
    return result.ok;
}
export function isErr(result) {
    return !result.ok;
}
export function mapResult(result, transform) {
    return result.ok ? ok(transform(result.value)) : result;
}
export function mapError(result, transform) {
    return result.ok ? result : err(transform(result.error));
}
export function flatMapResult(result, transform) {
    return result.ok ? transform(result.value) : result;
}
export function unwrapResult(result) {
    if (result.ok)
        return result.value;
    throw asError(result.error);
}
export async function tryAsync(operation) {
    try {
        return ok(await operation());
    }
    catch (error) {
        return failure(error);
    }
}
export function tryResult(operation) {
    try {
        return ok(operation());
    }
    catch (error) {
        return failure(error);
    }
}
//# sourceMappingURL=result.js.map