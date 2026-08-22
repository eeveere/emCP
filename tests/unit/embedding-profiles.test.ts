import { describe, expect, it } from 'vitest';
import {
  createEmbeddingInputProfile,
  err,
  ok,
  prepareEmbeddingInputs,
  validateEmbeddingProfileIdentity,
  type EmbeddingInputProfile,
} from '../../src/core/index.js';

describe('embedding input profiles', () => {
  it('uses the generic identity transformation for every explicit purpose', async () => {
    const created = createEmbeddingInputProfile({ id: 'generic' });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    for (const purpose of ['document', 'query', 'diagnostic'] as const) {
      await expect(prepareEmbeddingInputs(created.value, ['same text'], purpose)).resolves.toEqual(
        ok(['same text']),
      );
    }
    expect(created.value.identity).toMatchObject({ id: 'generic', version: '1' });
  });

  it('implements Nomic conventions through the same purpose-aware contract', async () => {
    const created = createEmbeddingInputProfile({ id: 'nomic-v1.5' });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    await expect(prepareEmbeddingInputs(created.value, ['chunk'], 'document')).resolves.toEqual(
      ok(['search_document: chunk']),
    );
    await expect(prepareEmbeddingInputs(created.value, ['question'], 'query')).resolves.toEqual(
      ok(['search_query: question']),
    );
    await expect(prepareEmbeddingInputs(created.value, ['probe'], 'diagnostic')).resolves.toEqual(
      ok(['search_query: probe']),
    );
  });

  it('fingerprints custom transformations without exposing their prefix text', async () => {
    const first = createEmbeddingInputProfile({
      id: 'custom',
      documentPrefix: 'private-document-prefix ',
      queryPrefix: 'private-query-prefix ',
      diagnosticPrefix: 'private-diagnostic-prefix ',
    });
    const repeated = createEmbeddingInputProfile({
      id: 'custom',
      documentPrefix: 'private-document-prefix ',
      queryPrefix: 'private-query-prefix ',
      diagnosticPrefix: 'private-diagnostic-prefix ',
    });
    const changed = createEmbeddingInputProfile({
      id: 'custom',
      documentPrefix: 'different ',
      queryPrefix: 'private-query-prefix ',
      diagnosticPrefix: 'private-diagnostic-prefix ',
    });
    expect(first.ok && repeated.ok && changed.ok).toBe(true);
    if (!first.ok || !repeated.ok || !changed.ok) return;

    expect(first.value.identity.fingerprint).toBe(repeated.value.identity.fingerprint);
    expect(first.value.identity.fingerprint).not.toBe(changed.value.identity.fingerprint);
    expect(JSON.stringify(first.value.identity)).not.toContain('private');
    await expect(prepareEmbeddingInputs(first.value, ['source'], 'document')).resolves.toEqual(
      ok(['private-document-prefix source']),
    );
  });

  it('supports asynchronous extensions while preserving order and typed failures', async () => {
    const profile: EmbeddingInputProfile = {
      identity: { id: 'extension', version: '2', fingerprint: 'extension-v2' },
      prepare: (input, purpose) =>
        Promise.resolve(
          input === 'bad' ? err(new Error('rejected input')) : ok(`${purpose}:${input}`),
        ),
    };
    await expect(prepareEmbeddingInputs(profile, ['one', 'two'], 'query')).resolves.toEqual(
      ok(['query:one', 'query:two']),
    );
    await expect(
      prepareEmbeddingInputs(profile, ['one', 'bad', 'three'], 'document'),
    ).resolves.toMatchObject({ ok: false, error: { message: 'rejected input' } });

    const hostile: EmbeddingInputProfile = {
      identity: { id: 'hostile', version: '1', fingerprint: 'hostile-v1' },
      prepare: () => {
        throw new Error('profile failure');
      },
    };
    await expect(prepareEmbeddingInputs(hostile, ['text'], 'diagnostic')).resolves.toMatchObject({
      ok: false,
      error: { message: 'profile failure' },
    });
  });

  it('requires bounded public identity fields and an opaque SHA-256 fingerprint', () => {
    expect(
      validateEmbeddingProfileIdentity({
        id: 'extension',
        version: '2',
        fingerprint: 'a'.repeat(64),
      }),
    ).toMatchObject({ ok: true });
    expect(
      validateEmbeddingProfileIdentity({
        id: 'api-secret-value',
        version: '2',
        fingerprint: 'not-a-fingerprint',
      }),
    ).toMatchObject({ ok: false, error: { code: 'configuration' } });
  });
});
