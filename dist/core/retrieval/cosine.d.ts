import { type Result } from '../result/index.js';
import type { VectorSearchCandidate, VectorSearchEngine, VectorSearchMatch } from './types.js';
export declare class ExactCosineVectorSearch implements VectorSearchEngine {
    search(queryVector: readonly number[], candidates: readonly VectorSearchCandidate[], limit: number): Result<readonly VectorSearchMatch[]>;
    private searchValidated;
}
//# sourceMappingURL=cosine.d.ts.map