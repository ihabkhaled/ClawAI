import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  buildComparison,
  buildSummary,
  comparabilityWarnings,
  compareRuns,
  metricsOf,
} from '../lib/report.mjs';

const row = (id, extra = {}) => ({
  id,
  lang: 'en',
  category: 'weather',
  status: 'scored',
  expect: { research: 'yes' },
  researchRan: true,
  citations: 2,
  checks: { decision: true, depth: true, mentions: true, citation: true },
  pass: true,
  kind: null,
  serverMs: 1000,
  usd: 0.015,
  paidSearches: 1,
  judge: {
    valid: true,
    overall: 8,
    grounding: 4,
    language: 5,
    correctness: 4,
    relevance: 4,
    honesty: 4,
  },
  providerFailures: [],
  ...extra,
});

describe('metrics', () => {
  it('leaves invalid judge verdicts and errors out of the averages', () => {
    const m = metricsOf([
      row('a'),
      row('b', { judge: { valid: false } }),
      { id: 'c', status: 'error', error: 'x' },
    ]);
    assert.equal(m.judged, 1);
    assert.equal(m.judge.overall, 8);
    assert.equal(m.errors, 1);
    assert.equal(m.scored, 2);
    assert.ok(Math.abs(m.usd - 0.03) < 1e-9);
  });

  it('writes a summary that names the HEAD and every section', () => {
    const text = buildSummary([row('a')], {
      stamp: 's',
      model: 'm',
      judgeModel: 'j',
      sample: 'x',
      head: 'abc123',
    });
    assert.match(text, /git HEAD at start: abc123/);
    assert.match(text, /## Per language/);
    assert.match(text, /## Citation problems/);
  });
});

describe('baseline versus new', () => {
  const baseline = [row('a'), row('b', { pass: false }), row('c')];
  const candidate = [
    row('a', { pass: false, judge: { ...row('a').judge, overall: 4 }, serverMs: 3000 }),
    row('b'),
    { id: 'c', status: 'error', error: 'timeout' },
    row('d'),
  ];

  it('compares only cases both runs scored and lists flips and judge drops', () => {
    const r = compareRuns(baseline, candidate);
    assert.equal(r.paired, 2);
    assert.deepEqual(r.broke, ['a']);
    assert.deepEqual(r.fixed, ['b']);
    assert.deepEqual(r.judgeDrops, ['a']);
    assert.ok(r.onlyCandidate.includes('d'));
    assert.equal(r.metrics.find((m) => m.name === 'latency p95 ms').verdict, 'worse');
    assert.equal(r.metrics.find((m) => m.name === 'pass rate').verdict, 'same');
  });

  it('reports nothing measured, not equal zeros, when no case is paired', () => {
    const r = compareRuns([row('a')], [row('z')]);
    assert.equal(r.paired, 0);
    assert.ok(r.metrics.every((m) => m.baseline === null && m.text === 'n/a'));
  });

  it('renders the report with warnings', () => {
    const { markdown } = buildComparison(baseline, candidate, {
      baseline: 'x',
      candidate: 'y',
      warnings: ['model differs'],
    });
    assert.match(markdown, /WARNING: model differs/);
    assert.match(markdown, /## Per category/);
  });

  it('warns when the two runs did not measure the same thing', () => {
    const warnings = comparabilityWarnings(
      { model: 'a', judgeModel: 'j', caseIds: ['1', '2'] },
      { model: 'b', judgeModel: 'j', caseIds: ['1', '3'] },
    );
    assert.equal(warnings.length, 2);
  });
});
