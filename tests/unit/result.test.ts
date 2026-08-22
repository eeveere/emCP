import { describe, expect, it } from 'vitest';
import { ApplicationError, err, failure, ok, sanitizeError } from '../../src/core/index.js';

describe('Result errors', () => {
  it('keeps the original error for control flow while serializing a safe DTO', () => {
    const error = new ApplicationError('chunk extraction failed', 'extract.failed', {
      apiKey: 'must-not-appear',
      file: 'src/index.ts',
    });
    const result = err(error);

    expect(result.error).toBe(error);
    const serialized = JSON.parse(JSON.stringify(result)) as {
      ok: boolean;
      error: { name: string; message: string; code: string; details: Record<string, string> };
    };
    expect(serialized).toMatchObject({
      ok: false,
      error: {
        name: 'ApplicationError',
        message: 'chunk extraction failed',
        code: 'extract.failed',
        details: { apiKey: '[redacted]', file: 'src/index.ts' },
      },
    });
    expect(JSON.stringify(serialized)).not.toContain('must-not-appear');
  });

  it('handles circular causes and hostile non-Error values without throwing', () => {
    const error = new Error('outer') as Error & { code: string; cause?: unknown };
    error.code = 'E_OUTER';
    error.cause = error;
    expect(() => JSON.stringify(sanitizeError(error, { includeCause: true }))).not.toThrow();
    expect(sanitizeError(error, { includeCause: true })).toMatchObject({
      code: 'E_OUTER',
      cause: { message: '[circular]' },
    });

    const hostile = Object.create(null) as { toString?: () => string };
    hostile.toString = () => {
      throw new Error('do not leak');
    };
    const failed = failure(hostile);
    expect(failed.error).toBeInstanceOf(Error);
    expect(() => JSON.stringify(failed)).not.toThrow();
  });

  it('serializes hostile errors and non-JSON success values defensively', () => {
    const hostileError = new Error('initial');
    Object.defineProperty(hostileError, 'message', {
      get: () => {
        throw new Error('hostile getter');
      },
    });
    expect(() => JSON.stringify(err(hostileError))).not.toThrow();

    const circular: { count: bigint; self?: unknown } = { count: 2n };
    circular.self = circular;
    const serialized = JSON.parse(JSON.stringify(ok(circular))) as {
      value: { count: string; self: string };
    };
    expect(serialized.value).toEqual({ count: '2', self: '[circular]' });
  });

  it('preserves token-count metadata while redacting credential tokens', () => {
    const serialized = JSON.parse(
      JSON.stringify(
        ok({
          tokenCount: 3,
          maximumTokens: 900,
          token: 'credential-token',
          accessToken: 'access-token',
          apiToken: 'api-token',
          clientToken: 'client-token',
          provider_token: 'provider-token',
          sessionTokenCount: 'not-a-count',
          clientSecret: 'client-secret',
        }),
      ),
    ) as {
      value: Record<string, number | string>;
    };

    expect(serialized.value).toEqual({
      tokenCount: 3,
      maximumTokens: 900,
      token: '[redacted]',
      accessToken: '[redacted]',
      apiToken: '[redacted]',
      clientToken: '[redacted]',
      provider_token: '[redacted]',
      sessionTokenCount: '[redacted]',
      clientSecret: '[redacted]',
    });
  });
});
