import { type Result } from '../result/index.js';
import type { VectorSearchCandidate, VectorSearchEngine, VectorSearchMatch, VectorValues } from './types.js';
export declare class ExactCosineVectorSearch implements VectorSearchEngine {
    search(queryVector: VectorValues, candidates: readonly VectorSearchCandidate[], limit: number): Result<readonly VectorSearchMatch[]>;
    private searchValidated;
}
//# sourceMappingURL=cosine.d.ts.map