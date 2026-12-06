import type { RuntimeConfig } from '../../config/index.js';
import { type EmbeddingProvider } from '../embedding/index.js';
import { type AsyncResult } from '../result/index.js';
import { type IndexBuildOptions, type IndexBuildReport, type IndexIdentity, type IndexingDependencies, type IndexStatus } from './types.js';
export declare function indexIdentitiesEqual(left: IndexIdentity, right: IndexIdentity): boolean;
export declare function getRepositoryIndexStatus(databasePath: string): AsyncResult<IndexStatus>;
export declare function buildRepositoryIndex(config: RuntimeConfig, provider: EmbeddingProvider, options?: IndexBuildOptions, dependencies?: IndexingDependencies): AsyncResult<IndexBuildReport>;
//# sourceMappingURL=indexer.d.ts.map