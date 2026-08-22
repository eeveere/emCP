import { describe, expect, it } from 'vitest';
import {
  buildLexicalMatchExpression,
  evaluateRetrievalRankings,
  InvalidRetrievalEvaluationError,
  InvalidSemanticVectorError,
  MAXIMUM_LEXICAL_QUERY_TERMS,
  ReciprocalRankFusion,
  SQLiteFts5LexicalSearch,
} from '../../src/core/index.js';

describe('reciprocal-rank fusion', () => {
  it('promotes candidates supported by both retrievers and preserves stable sequence ties', () => {
    const fused = new ReciprocalRankFusion().fuse(
      [
        { key: 0, semanticRank: 1, semanticScore: 0.99 },
        {
          key: 2,
          semanticRank: 2,
          semanticScore: 0.8,
          lexicalRank: 1,
          lexicalScore: 0.4,
        },
        { key: 3, lexicalRank: 2, lexicalScore: 0.3 },
        { key: 1, lexicalRank: 3, lexicalScore: 0.2 },
      ],
      4,
    );
    expect(fused.ok).toBe(true);
    if (!fused.ok) return;
    expect(fused.value.map(({ key }) => key)).toEqual([2, 0, 3, 1]);
    expect(fused.value[0]).toMatchObject({
      key: 2,
      semanticRank: 2,
      lexicalRank: 1,
    });
    expect(fused.value[0]?.score).toBeGreaterThan(0.98);

    const tied = new ReciprocalRankFusion().fuse(
      [
        { key: 1, lexicalRank: 1, lexicalScore: 1 },
        { key: 0, semanticRank: 1, semanticScore: 1 },
      ],
      2,
    );
    expect(tied).toMatchObject({ ok: true, value: [{ key: 0 }, { key: 1 }] });
  });

  it('returns errors for malformed ranks, duplicate keys, and hostile candidates', () => {
    const fusion = new ReciprocalRankFusion();
    const missingScore = fusion.fuse([{ key: 0, semanticRank: 1 }], 1);
    expect(!missingScore.ok && missingScore.error).toBeInstanceOf(InvalidSemanticVectorError);
    const duplicate = fusion.fuse(
      [
        { key: 0, semanticRank: 1, semanticScore: 1 },
        { key: 0, lexicalRank: 1, lexicalScore: 1 },
      ],
      2,
    );
    expect(!duplicate.ok && duplicate.error).toBeInstanceOf(InvalidSemanticVectorError);

    const hostile = new Proxy(
      { key: 0, semanticRank: 1, semanticScore: 1 },
      {
        get() {
          throw new Error('hostile fusion candidate');
        },
      },
    );
    expect(fusion.fuse([hostile], 1)).toEqual({
      ok: false,
      error: new Error('hostile fusion candidate'),
    });
    const malformed = fusion.fuse([null] as never[], 1);
    expect(!malformed.ok && malformed.error).toBeInstanceOf(InvalidSemanticVectorError);
  });
});

describe('lexical query construction', () => {
  it('creates a bounded, quoted OR expression from unique Unicode terms', () => {
    expect(buildLexicalMatchExpression('save(database) SAVE naïve')).toBe(
      '"save" OR "database" OR "naïve"',
    );
    expect(buildLexicalMatchExpression('***')).toBeUndefined();
    expect(buildLexicalMatchExpression('__proto__ constructor toString')).toBe(
      '"__proto__" OR "constructor" OR "toString"',
    );
    const manyTerms = Array.from(
      { length: MAXIMUM_LEXICAL_QUERY_TERMS + 10 },
      (_, index) => `term${index}`,
    ).join(' ');
    expect(buildLexicalMatchExpression(manyTerms)?.split(' OR ')).toHaveLength(
      MAXIMUM_LEXICAL_QUERY_TERMS,
    );
  });

  it('returns a validation Result for a malformed lexical backend request', () => {
    const result = new SQLiteFts5LexicalSearch().search(undefined as never);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.error).toMatchObject({ code: 'retrieval.invalid_options' });
  });
});

describe('offline retrieval evaluation', () => {
  it('computes binary ranking metrics at a fixed cutoff', () => {
    const evaluated = evaluateRetrievalRankings(
      [
        {
          id: 'mixed-results',
          query: 'find authentication',
          relevantIds: ['auth-a', 'auth-b'],
          retrievedIds: ['noise', 'auth-a', 'auth-b'],
        },
        {
          id: '__proto__',
          query: 'missing persistence result',
          relevantIds: ['database'],
          retrievedIds: ['noise', 'other'],
        },
      ],
      3,
    );
    expect(evaluated.ok).toBe(true);
    if (!evaluated.ok) return;
    expect(evaluated.value).toMatchObject({
      cutoff: 3,
      caseCount: 2,
      cases: [
        {
          relevantRetrievedCount: 2,
          precision: 2 / 3,
          recall: 1,
          reciprocalRank: 0.5,
        },
        { relevantRetrievedCount: 0, hitRate: 0 },
      ],
      metrics: { hitRate: 0.5, meanRecall: 0.5, meanReciprocalRank: 0.25 },
    });
    expect(evaluated.value.metrics.meanAveragePrecision).toBeCloseTo(7 / 24);
    expect(evaluated.value.metrics.meanNormalizedDiscountedCumulativeGain).toBeGreaterThan(0.34);
  });

  it('rejects invalid cutoffs, duplicate cases, and duplicate ranking IDs', () => {
    const invalidCutoff = evaluateRetrievalRankings([], 0);
    expect(!invalidCutoff.ok && invalidCutoff.error).toBeInstanceOf(
      InvalidRetrievalEvaluationError,
    );
    const duplicateCases = evaluateRetrievalRankings([
      { id: 'same', query: 'one', relevantIds: ['a'], retrievedIds: [] },
      { id: 'same', query: 'two', relevantIds: ['b'], retrievedIds: [] },
    ]);
    expect(!duplicateCases.ok && duplicateCases.error).toBeInstanceOf(
      InvalidRetrievalEvaluationError,
    );
    const duplicateResults = evaluateRetrievalRankings([
      { id: 'case', query: 'query', relevantIds: ['a'], retrievedIds: ['a', 'a'] },
    ]);
    expect(!duplicateResults.ok && duplicateResults.error).toBeInstanceOf(
      InvalidRetrievalEvaluationError,
    );

    const malformedCase = evaluateRetrievalRankings([undefined] as never[]);
    expect(!malformedCase.ok && malformedCase.error).toBeInstanceOf(
      InvalidRetrievalEvaluationError,
    );
  });

  it('produces a JSON-safe report without changing metric values', () => {
    const evaluated = evaluateRetrievalRankings([
      { id: 'json', query: 'query', relevantIds: ['a'], retrievedIds: ['a'] },
    ]);
    expect(evaluated.ok).toBe(true);
    const serialized = JSON.stringify(evaluated);
    const parsed: unknown = JSON.parse(serialized) as unknown;
    expect(parsed).toMatchObject({
      ok: true,
      value: { metrics: { hitRate: 1, meanReciprocalRank: 1 } },
    });
  });
});
