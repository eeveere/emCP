import { asError, err, ok } from '../result/index.js';
import { InvalidSemanticSearchOptionsError, InvalidSemanticVectorError } from './errors.js';
import { RECIPROCAL_RANK_FUSION_CONSTANT, } from './types.js';
function validRank(value) {
    return value !== undefined && Number.isSafeInteger(value) && value > 0;
}
export class ReciprocalRankFusion {
    rankConstant;
    constructor(rankConstant = RECIPROCAL_RANK_FUSION_CONSTANT) {
        this.rankConstant = rankConstant;
    }
    fuse(candidates, limit) {
        try {
            if (!Number.isSafeInteger(limit) || limit <= 0) {
                return err(new InvalidSemanticSearchOptionsError('Hybrid fusion limit must be positive'));
            }
            if (!Number.isSafeInteger(this.rankConstant) || this.rankConstant < 0) {
                return err(new InvalidSemanticSearchOptionsError('Reciprocal-rank fusion constant must be a non-negative integer'));
            }
            const inputCandidates = candidates;
            if (!Array.isArray(inputCandidates)) {
                return err(new InvalidSemanticVectorError('Hybrid candidates must be a list'));
            }
            const keys = new Set();
            const semanticRanks = new Set();
            const lexicalRanks = new Set();
            const maximumScore = 2 / (this.rankConstant + 1);
            const matches = [];
            for (const candidate of candidates) {
                const inputCandidate = candidate;
                if (typeof inputCandidate !== 'object' || inputCandidate === null) {
                    return err(new InvalidSemanticVectorError('Hybrid candidates must be objects'));
                }
                if (!Number.isSafeInteger(candidate.key) || candidate.key < 0 || keys.has(candidate.key)) {
                    return err(new InvalidSemanticVectorError('Hybrid candidates must have unique non-negative sequence keys'));
                }
                keys.add(candidate.key);
                const hasSemanticRank = candidate.semanticRank !== undefined;
                const hasLexicalRank = candidate.lexicalRank !== undefined;
                if (!hasSemanticRank && !hasLexicalRank) {
                    return err(new InvalidSemanticVectorError('Hybrid candidate has no retrieval rank'));
                }
                if (hasSemanticRank !== (candidate.semanticScore !== undefined) ||
                    hasLexicalRank !== (candidate.lexicalScore !== undefined)) {
                    return err(new InvalidSemanticVectorError('Hybrid candidate ranks and scores must be paired'));
                }
                if ((hasSemanticRank && !validRank(candidate.semanticRank)) ||
                    (hasLexicalRank && !validRank(candidate.lexicalRank)) ||
                    (candidate.semanticScore !== undefined && !Number.isFinite(candidate.semanticScore)) ||
                    (candidate.lexicalScore !== undefined && !Number.isFinite(candidate.lexicalScore))) {
                    return err(new InvalidSemanticVectorError('Hybrid candidate contains an invalid rank'));
                }
                if ((candidate.semanticRank !== undefined && semanticRanks.has(candidate.semanticRank)) ||
                    (candidate.lexicalRank !== undefined && lexicalRanks.has(candidate.lexicalRank))) {
                    return err(new InvalidSemanticVectorError('Hybrid retrieval ranks must be unique'));
                }
                if (candidate.semanticRank !== undefined)
                    semanticRanks.add(candidate.semanticRank);
                if (candidate.lexicalRank !== undefined)
                    lexicalRanks.add(candidate.lexicalRank);
                const rawScore = (candidate.semanticRank === undefined
                    ? 0
                    : 1 / (this.rankConstant + candidate.semanticRank)) +
                    (candidate.lexicalRank === undefined
                        ? 0
                        : 1 / (this.rankConstant + candidate.lexicalRank));
                const score = Math.max(0, Math.min(1, rawScore / maximumScore));
                matches.push({
                    key: candidate.key,
                    score,
                    ...(candidate.semanticRank === undefined
                        ? {}
                        : {
                            semanticRank: candidate.semanticRank,
                            semanticScore: candidate.semanticScore,
                        }),
                    ...(candidate.lexicalRank === undefined
                        ? {}
                        : { lexicalRank: candidate.lexicalRank, lexicalScore: candidate.lexicalScore }),
                });
            }
            matches.sort((left, right) => right.score - left.score || left.key - right.key);
            return ok(matches.slice(0, limit));
        }
        catch (error) {
            return err(asError(error));
        }
    }
}
//# sourceMappingURL=fusion.js.map