import type { RuntimeConfig } from '../../config/index.js';
import { type EmbeddingProvider } from '../embedding/index.js';
import { type AsyncResult } from '../result/index.js';
import { type RetrievalDependencies, type SemanticSearchOptions, type SemanticSearchReport } from './types.js';
export declare function searchRepository(config: RuntimeConfig, provider: EmbeddingProvider, query: string, options?: SemanticSearchOptions, dependencies?: RetrievalDependencies): AsyncResult<SemanticSearchReport>;
//# sourceMappingURL=search.d.ts.map