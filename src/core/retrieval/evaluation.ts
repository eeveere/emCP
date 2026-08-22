import { asError, err, ok, type Result } from '../result/index.js';
import { InvalidRetrievalEvaluationError } from './errors.js';
import type {
  RetrievalEvaluationCase,
  RetrievalEvaluationCaseReport,
  RetrievalEvaluationReport,
} from './types.js';

function validateIds(
  values: unknown,
  label: string,
  requireValue: boolean,
): Result<ReadonlySet<string>> {
  if (!Array.isArray(values)) {
    return err(new InvalidRetrievalEvaluationError(`${label} must be an array`));
  }
  if (requireValue && values.length === 0) {
    return err(new InvalidRetrievalEvaluationError(`${label} must contain at least one chunk ID`));
  }
  const ids = new Set<string>();
  for (const value of values) {
    if (typeof value !== 'string' || value.trim() === '' || ids.has(value)) {
      return err(
        new InvalidRetrievalEvaluationError(`${label} must contain unique non-empty chunk IDs`),
      );
    }
    ids.add(value);
  }
  return ok(ids);
}

function discountedGainAt(rank: number): number {
  return 1 / Math.log2(rank + 1);
}

function evaluateCase(
  evaluationCase: RetrievalEvaluationCase | null | undefined,
  cutoff: number,
): Result<RetrievalEvaluationCaseReport> {
  if (typeof evaluationCase !== 'object' || evaluationCase === null) {
    return err(new InvalidRetrievalEvaluationError('Evaluation cases must be objects'));
  }
  if (typeof evaluationCase.id !== 'string' || evaluationCase.id.trim() === '') {
    return err(new InvalidRetrievalEvaluationError('Evaluation case ID must not be empty'));
  }
  if (typeof evaluationCase.query !== 'string' || evaluationCase.query.trim() === '') {
    return err(new InvalidRetrievalEvaluationError('Evaluation query must not be empty'));
  }
  const relevant = validateIds(evaluationCase.relevantIds, 'Relevant IDs', true);
  if (!relevant.ok) return relevant;
  const retrieved = validateIds(evaluationCase.retrievedIds, 'Retrieved IDs', false);
  if (!retrieved.ok) return retrieved;

  const rankedIds = evaluationCase.retrievedIds.slice(0, cutoff);
  let relevantRetrievedCount = 0;
  let reciprocalRank = 0;
  let precisionSum = 0;
  let discountedCumulativeGain = 0;
  for (let index = 0; index < rankedIds.length; index += 1) {
    const id = rankedIds[index];
    if (id === undefined || !relevant.value.has(id)) continue;
    relevantRetrievedCount += 1;
    const rank = index + 1;
    if (reciprocalRank === 0) reciprocalRank = 1 / rank;
    precisionSum += relevantRetrievedCount / rank;
    discountedCumulativeGain += discountedGainAt(rank);
  }
  const idealRelevantCount = Math.min(relevant.value.size, cutoff);
  let idealDiscountedCumulativeGain = 0;
  for (let rank = 1; rank <= idealRelevantCount; rank += 1) {
    idealDiscountedCumulativeGain += discountedGainAt(rank);
  }

  return ok({
    id: evaluationCase.id,
    query: evaluationCase.query,
    relevantCount: relevant.value.size,
    retrievedCount: rankedIds.length,
    relevantRetrievedCount,
    hitRate: relevantRetrievedCount > 0 ? 1 : 0,
    precision: relevantRetrievedCount / cutoff,
    recall: relevantRetrievedCount / relevant.value.size,
    reciprocalRank,
    averagePrecision: idealRelevantCount === 0 ? 0 : precisionSum / idealRelevantCount,
    normalizedDiscountedCumulativeGain:
      idealDiscountedCumulativeGain === 0
        ? 0
        : discountedCumulativeGain / idealDiscountedCumulativeGain,
  });
}

export function evaluateRetrievalRankings(
  cases: readonly RetrievalEvaluationCase[],
  cutoff = 10,
): Result<RetrievalEvaluationReport> {
  try {
    if (!Number.isSafeInteger(cutoff) || cutoff <= 0) {
      return err(
        new InvalidRetrievalEvaluationError('Evaluation cutoff must be a positive integer', {
          cutoff,
        }),
      );
    }
    const inputCases: unknown = cases;
    if (!Array.isArray(inputCases) || inputCases.length === 0) {
      return err(new InvalidRetrievalEvaluationError('At least one evaluation case is required'));
    }

    const caseIds = new Set<string>();
    const reports: RetrievalEvaluationCaseReport[] = [];
    for (const evaluationCase of cases) {
      const report = evaluateCase(evaluationCase, cutoff);
      if (!report.ok) return report;
      if (caseIds.has(report.value.id)) {
        return err(new InvalidRetrievalEvaluationError('Evaluation case IDs must be unique'));
      }
      caseIds.add(report.value.id);
      reports.push(report.value);
    }

    const caseCount = reports.length;
    const mean = (select: (report: RetrievalEvaluationCaseReport) => number): number =>
      reports.reduce((total, report) => total + select(report), 0) / caseCount;
    return ok({
      cutoff,
      caseCount,
      cases: reports,
      metrics: {
        hitRate: mean((report) => report.hitRate),
        meanPrecision: mean((report) => report.precision),
        meanRecall: mean((report) => report.recall),
        meanReciprocalRank: mean((report) => report.reciprocalRank),
        meanAveragePrecision: mean((report) => report.averagePrecision),
        meanNormalizedDiscountedCumulativeGain: mean(
          (report) => report.normalizedDiscountedCumulativeGain,
        ),
      },
    });
  } catch (error) {
    return err(asError(error));
  }
}
