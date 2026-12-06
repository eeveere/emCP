import { type Result } from '../result/index.js';
import { type HybridFusionCandidate, type HybridFusionEngine, type HybridFusionMatch } from './types.js';
export declare class ReciprocalRankFusion implements HybridFusionEngine {
    private readonly rankConstant;
    constructor(rankConstant?: number);
    fuse(candidates: readonly HybridFusionCandidate[], limit: number): Result<readonly HybridFusionMatch[]>;
}
//# sourceMappingURL=fusion.d.ts.map