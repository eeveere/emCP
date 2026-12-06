const REDACTED = '[redacted]';
const CIRCULAR = '[circular]';
const TRUNCATED = '[truncated]';
const SENSITIVE_KEY = /(?:api[-_]?key|authorization|cookie|credential|password|secret|token)/i;
const TOKEN_METADATA_KEY = /(?:token[-_]?(?:budget|count|length|limit)|(?:cached|completion|estimated|input|maximum|minimum|output|overlap|prompt|target|total)[-_]?tokens?)$/i;
function requiredOptions(options) {
    return {
        includeCause: options.includeCause ?? false,
        includeStack: options.includeStack ?? false,
        maximumDepth: options.maximumDepth ?? 5,
        maximumStringLength: options.maximumStringLength ?? 8_192,
    };
}
function boundedString(value, maximumLength) {
    let output;
    try {
        output = typeof value === 'string' ? value : String(value);
    }
    catch {
        output = '[unprintable]';
    }
    if (output.length <= maximumLength)
        return output;
    return `${output.slice(0, maximumLength)}${TRUNCATED}`;
}
function errorProperty(error, key) {
    try {
        return error[key];
    }
    catch {
        return undefined;
    }
}
function isError(value) {
    try {
        return value instanceof Error;
    }
    catch {
        return false;
    }
}
function isSensitiveKey(key, value) {
    const isNumericMetadata = TOKEN_METADATA_KEY.test(key) && (typeof value === 'number' || typeof value === 'bigint');
    return SENSITIVE_KEY.test(key) && !isNumericMetadata;
}
function sanitizeValue(value, options, seen, depth) {
    if (value === null || typeof value === 'boolean')
        return value;
    if (typeof value === 'string')
        return boundedString(value, options.maximumStringLength);
    if (typeof value === 'number')
        return Number.isFinite(value) ? value : String(value);
    if (typeof value === 'bigint' || typeof value === 'symbol' || typeof value === 'function') {
        return boundedString(value, options.maximumStringLength);
    }
    if (typeof value === 'undefined')
        return 'undefined';
    if (depth >= options.maximumDepth)
        return TRUNCATED;
    if (isError(value))
        return sanitizeErrorInternal(value, options, seen, depth + 1);
    if (typeof value !== 'object')
        return boundedString(value, options.maximumStringLength);
    if (seen.has(value))
        return CIRCULAR;
    seen.add(value);
    try {
        if (Array.isArray(value)) {
            return value.map((entry) => sanitizeValue(entry, options, seen, depth + 1));
        }
        const output = Object.create(null);
        for (const [key, entry] of Object.entries(value)) {
            output[key] = isSensitiveKey(key, entry)
                ? REDACTED
                : sanitizeValue(entry, options, seen, depth + 1);
        }
        return output;
    }
    catch {
        return '[unreadable]';
    }
    finally {
        seen.delete(value);
    }
}
function sanitizeErrorInternal(input, options, seen, depth) {
    if (!isError(input)) {
        return {
            name: 'Error',
            message: boundedString(input, options.maximumStringLength),
        };
    }
    if (seen.has(input))
        return { name: 'Error', message: CIRCULAR };
    seen.add(input);
    try {
        const name = errorProperty(input, 'name');
        const message = errorProperty(input, 'message');
        const serialized = {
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
    }
    finally {
        seen.delete(input);
    }
}
export function sanitizeError(error, options = {}) {
    return sanitizeErrorInternal(error, requiredOptions(options), new WeakSet(), 0);
}
export function sanitizeJsonValue(value, options = {}) {
    return sanitizeValue(value, requiredOptions(options), new WeakSet(), 0);
}
export function asError(error) {
    if (isError(error))
        return error;
    return new Error(boundedString(error, 8_192));
}
export class ApplicationError extends Error {
    code;
    details;
    constructor(message, code, details, options) {
        super(message, options);
        this.code = code;
        this.details = details;
        this.name = 'ApplicationError';
    }
    toJSON() {
        return sanitizeError(this);
    }
}
//# sourceMappingURL=errors.js.map