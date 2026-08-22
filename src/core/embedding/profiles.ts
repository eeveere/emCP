import { createHash } from 'node:crypto';
import { asError, err, ok, type AsyncResult, type Result } from '../result/index.js';
import { EmbeddingError } from './errors.js';
import type {
  EmbeddingInputProfile,
  EmbeddingProfileConfiguration,
  EmbeddingProfileIdentity,
  EmbeddingPurpose,
} from './types.js';

export const GENERIC_EMBEDDING_PROFILE_ID = 'generic';
export const GENERIC_EMBEDDING_PROFILE_VERSION = '1';
export const NOMIC_V15_EMBEDDING_PROFILE_ID = 'nomic-v1.5';
export const NOMIC_V15_EMBEDDING_PROFILE_VERSION = '1';

interface Prefixes {
  diagnostic: string;
  document: string;
  query: string;
}

function profileFingerprint(id: string, version: string, prefixes: Prefixes): string {
  return createHash('sha256').update(JSON.stringify({ id, version, prefixes })).digest('hex');
}

function profileIdentity(
  id: string,
  version: string,
  prefixes: Prefixes,
): EmbeddingProfileIdentity {
  return Object.freeze({ id, version, fingerprint: profileFingerprint(id, version, prefixes) });
}

const GENERIC_PREFIXES: Prefixes = Object.freeze({ diagnostic: '', document: '', query: '' });

export const GENERIC_EMBEDDING_PROFILE_IDENTITY = profileIdentity(
  GENERIC_EMBEDDING_PROFILE_ID,
  GENERIC_EMBEDDING_PROFILE_VERSION,
  GENERIC_PREFIXES,
);

class PrefixEmbeddingProfile implements EmbeddingInputProfile {
  public readonly identity: EmbeddingProfileIdentity;

  public constructor(
    id: string,
    version: string,
    private readonly prefixes: Prefixes,
  ) {
    this.identity = profileIdentity(id, version, prefixes);
  }

  public prepare(input: string, purpose: EmbeddingPurpose): Result<string> {
    try {
      if (typeof input !== 'string' || input.trim() === '') {
        return err(new EmbeddingError('Embedding inputs must not be empty', 'configuration'));
      }
      const prefix = this.prefixes[purpose];
      if (typeof prefix !== 'string') {
        return err(new EmbeddingError('Unknown embedding input purpose', 'configuration'));
      }
      return ok(`${prefix}${input}`);
    } catch (error) {
      return err(asError(error));
    }
  }
}

export function createEmbeddingInputProfile(
  configuration: EmbeddingProfileConfiguration,
): Result<EmbeddingInputProfile> {
  try {
    if (configuration.id === 'generic') {
      return ok(
        new PrefixEmbeddingProfile(
          GENERIC_EMBEDDING_PROFILE_ID,
          GENERIC_EMBEDDING_PROFILE_VERSION,
          GENERIC_PREFIXES,
        ),
      );
    }
    if (configuration.id === 'nomic-v1.5') {
      return ok(
        new PrefixEmbeddingProfile(
          NOMIC_V15_EMBEDDING_PROFILE_ID,
          NOMIC_V15_EMBEDDING_PROFILE_VERSION,
          {
            diagnostic: 'search_query: ',
            document: 'search_document: ',
            query: 'search_query: ',
          },
        ),
      );
    }
    return ok(
      new PrefixEmbeddingProfile('custom', '1', {
        diagnostic: configuration.diagnosticPrefix,
        document: configuration.documentPrefix,
        query: configuration.queryPrefix,
      }),
    );
  } catch (error) {
    return err(asError(error));
  }
}

export async function prepareEmbeddingInputs(
  profile: EmbeddingInputProfile,
  inputs: readonly string[],
  purpose: EmbeddingPurpose,
): AsyncResult<readonly string[]> {
  try {
    const prepared: string[] = [];
    for (const input of inputs) {
      const result = await profile.prepare(input, purpose);
      if (!result.ok) return result;
      if (typeof result.value !== 'string' || result.value.trim() === '') {
        return err(
          new EmbeddingError(
            'Embedding profile returned an invalid prepared input',
            'configuration',
          ),
        );
      }
      prepared.push(result.value);
    }
    return ok(prepared);
  } catch (error) {
    return err(asError(error));
  }
}

export function embeddingProfilesEqual(
  left: EmbeddingProfileIdentity | undefined,
  right: EmbeddingProfileIdentity | undefined,
): boolean {
  const resolvedLeft = left ?? GENERIC_EMBEDDING_PROFILE_IDENTITY;
  const resolvedRight = right ?? GENERIC_EMBEDDING_PROFILE_IDENTITY;
  return (
    resolvedLeft.id === resolvedRight.id &&
    resolvedLeft.version === resolvedRight.version &&
    resolvedLeft.fingerprint === resolvedRight.fingerprint
  );
}

export function validateEmbeddingProfileIdentity(
  input: EmbeddingProfileIdentity,
): Result<EmbeddingProfileIdentity> {
  try {
    if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(input.id)) {
      return err(new EmbeddingError('Embedding profile ID is invalid', 'configuration'));
    }
    if (!/^[a-z0-9][a-z0-9._-]{0,31}$/.test(input.version)) {
      return err(new EmbeddingError('Embedding profile version is invalid', 'configuration'));
    }
    if (!/^[a-f0-9]{64}$/.test(input.fingerprint)) {
      return err(new EmbeddingError('Embedding profile fingerprint is invalid', 'configuration'));
    }
    return ok(Object.freeze({ ...input }));
  } catch (error) {
    return err(asError(error));
  }
}
