import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  buildLoadReport,
  FREE_PROVIDER_KINDS,
  LOAD_LIMITS,
  parseLoadArgs,
  peakMemory,
  stopReason,
  summarizeStep,
} from '../lib.mjs';

describe('load bounds', () => {
  it('cannot be made aggressive by any flag', () => {
    const opts = parseLoadArgs([
      '--steps',
      '1,500,9000',
      '--chat-steps',
      '100',
      '--requests',
      '100000',
      '--chat-requests',
      '999',
    ]);
    assert.ok(Math.max(...opts.steps) <= LOAD_LIMITS.maxConcurrency);
    assert.deepEqual(opts.chatSteps, [LOAD_LIMITS.maxChatConcurrency]);
    assert.equal(opts.requests, LOAD_LIMITS.maxRequestsPerStep);
    assert.equal(opts.chatRequests, LOAD_LIMITS.maxChatRequestsPerStep);
    assert.ok(parseLoadArgs(['--steps', '1,2,3,4,5,6']).steps.length <= LOAD_LIMITS.maxSteps);
  });

  it('refuses nonsense', () => {
    assert.throws(() => parseLoadArgs(['--steps', '0']));
    assert.throws(() => parseLoadArgs(['--targets', 'search,drop']));
    assert.throws(() => parseLoadArgs(['--host', 'x']));
    assert.throws(() => parseLoadArgs(['--requests']));
  });

  it('never lists a paid search provider as free', () => {
    assert.ok(!FREE_PROVIDER_KINDS.has('SERPAPI'));
    assert.ok(!FREE_PROVIDER_KINDS.has('BRAVE'));
  });
});

describe('step numbers', () => {
  const samples = [
    { ok: true, ms: 100, status: 200 },
    { ok: true, ms: 300, status: 200 },
    { ok: false, ms: 5, status: 429, error: 'HTTP 429' },
    { ok: false, ms: 9000, status: 502, error: 'HTTP 502 FETCH_FAILED' },
  ];
  const step = summarizeStep('search', 4, samples, 2000);

  it('counts throttling apart from failures and takes latency from successes only', () => {
    assert.equal(step.ok, 2);
    assert.equal(step.throttled, 1);
    assert.equal(step.failed, 1);
    assert.equal(step.errorRate, 0.25);
    assert.equal(step.p50Ms, 100);
    assert.equal(step.p95Ms, 300);
    assert.equal(step.perSecond, 1);
    assert.deepEqual(step.errors, { 'HTTP 429': 1, 'HTTP 502 FETCH_FAILED': 1 });
  });

  it('keeps the memory peak per container', () => {
    const peaks = peakMemory([
      { a: { memMiB: 100, cpuPct: 5 } },
      { a: { memMiB: 90, cpuPct: 50 } },
      {},
    ]);
    assert.deepEqual(peaks.a, { memMiB: 100, cpuPct: 50 });
  });

  it('stops everything on memory and one target on errors', () => {
    const limits = { researchContainer: 'r', memoryLimitMiB: 500 };
    assert.equal(stopReason({ ...step, memory: {} }, limits), null);
    assert.equal(
      stopReason({ ...step, memory: { r: { memMiB: 900, cpuPct: 1 } } }, limits).scope,
      'all',
    );
    assert.equal(stopReason({ ...step, errorRate: 0.5, memory: {} }, limits).scope, 'target');
  });

  it('renders a report row per step', () => {
    const text = buildLoadReport({
      stamp: 's',
      head: 'h',
      headAtEnd: 'h',
      base: 'b',
      provider: 'p',
      model: 'm',
      paidSearches: 0,
      containers: ['r', 'c'],
      steps: [{ ...step, memory: { r: { memMiB: 1, cpuPct: 2 } } }],
      notes: [],
    });
    assert.match(text, /\| search \| 4 \| 4 \| 2 \| 1 \| 1 \|/);
    assert.match(text, /paid searches caused: 0/);
  });
});
