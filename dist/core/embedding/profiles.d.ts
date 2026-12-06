import { type AsyncResult, type Result } from '../result/index.js';
import type { EmbeddingInputProfile, EmbeddingProfileConfiguration, EmbeddingProfileIdentity, EmbeddingPurpose } from './types.js';
export declare const GENERIC_EMBEDDING_PROFILE_ID = "generic";
export declare const GENERIC_EMBEDDING_PROFILE_VERSION = "1";
export declare const NOMIC_V15_EMBEDDING_PROFILE_ID = "nomic-v1.5";
export declare const NOMIC_V15_EMBEDDING_PROFILE_VERSION = "1";
export declare const GENERIC_EMBEDDING_PROFILE_IDENTITY: EmbeddingProfileIdentity;
export declare function createEmbeddingInputProfile(configuration: EmbeddingProfileConfiguration): Result<EmbeddingInputProfile>;
export declare function prepareEmbeddingInputs(profile: EmbeddingInputProfile, inputs: readonly string[], purpose: EmbeddingPurpose): AsyncResult<readonly string[]>;
export declare function embeddingProfilesEqual(left: EmbeddingProfileIdentity | undefined, right: EmbeddingProfileIdentity | undefined): boolean;
export declare function validateEmbeddingProfileIdentity(input: EmbeddingProfileIdentity): Result<EmbeddingProfileIdentity>;
//# sourceMappingURL=profiles.d.ts.map