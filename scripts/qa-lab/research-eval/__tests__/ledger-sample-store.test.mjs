import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { loadCases } from '../lib/cases.mjs';
import {
  addCounts,
  isEmptyResearch,
  isGatewayFailure,
  isQuotaError,
  retryThroughRestart,
  waitForStack,
} from '../lib/health.mjs';
import { assertLocalBase, paidSearchUnits, parseDockerStats } from '../lib/environment.mjs';
import {
  acquireLock,
  effectiveCap,
  estimatedPaidSearches,
  HARD_CAP_USD,
  SpendCapError,
  SpendLedger,
} from '../lib/ledger.mjs';
import { appendRow, pendingWork, readRows } from '../lib/run-store.mjs';
import { stratifiedSample } from '../lib/sample.mjs';
import { extractResearch, score } from '../lib/signals.mjs';
import { parseArgs } from '../run-eval.mjs';

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'research-eval-'));
after(() => fs.rmSync(temp, { recursive: true, force: true }));
const casesDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'cases');

describe('spend cap', () => {
  it('cannot be raised above 6 USD by any argument', () => {
    assert.equal(HARD_CAP_USD, 6);
    assert.equal(effectiveCap(1000), 6);
    assert.equal(effectiveCap(null), 6);
    assert.equal(effectiveCap(0.5), 0.5);
    assert.throws(() => effectiveCap(Number.NaN));
    assert.equal(new SpendLedger(path.join(temp, 'a.json'), { capUsd: 999 }).capUsd, 6);
  });

  it('refuses a reservation that could pass the cap, counting work in flight', () => {
    const ledger = new SpendLedger(path.join(temp, 'b.json'), { capUsd: 1 });
    ledger.reserve('x', 0.6);
    assert.throws(() => ledger.reserve('y', 0.6), SpendCapError);
    ledger.settle('x', 0.1);
    ledger.reserve('y', 0.6);
    assert.ok(Math.abs(ledger.remaining() - 0.3) < 1e-9);
  });

  it('persists spend so a later run sees it', () => {
    const file = path.join(temp, 'c.json');
    const first = new SpendLedger(file, { capUsd: 1 });
    first.reserve('x', 0.9);
    first.settle('x', 0.9);
    const second = new SpendLedger(file, { capUsd: 1 });
    assert.throws(() => second.reserve('y', 0.2), SpendCapError);
  });

  it('charges the held worst case when the real cost is unknown', () => {
    const ledger = new SpendLedger(path.join(temp, 'd.json'));
    ledger.reserve('x', 0.21);
    assert.equal(ledger.settle('x', Number.NaN), 0.21);
  });

  it('stops on a corrupt ledger instead of starting again from zero', () => {
    const file = path.join(temp, 'e.json');
    fs.writeFileSync(file, '{"entries":');
    assert.throws(() => new SpendLedger(file));
  });

  it('lets only one live process hold the ledger', () => {
    const file = path.join(temp, 'f.json');
    const release = acquireLock(file);
    assert.throws(() => acquireLock(file), /another run/);
    release();
    acquireLock(file)();
  });

  it('upper-bounds unmeasured paid searches', () => {
    assert.equal(estimatedPaidSearches({ researchRan: false, depth: 0 }), 0);
    assert.equal(estimatedPaidSearches({ researchRan: true, depth: 1 }), 4);
    assert.equal(estimatedPaidSearches({ researchRan: true, depth: 99 }), 14);
  });

  it('refuses a search price below the list price', () => {
    assert.throws(() => parseArgs(['--serp-usd', '0']));
    assert.equal(parseArgs(['--serp-usd', '0.02']).serpUsd, 0.02);
  });
});

describe('stratified sample', () => {
  const { cases, errors } = loadCases(casesDir);

  it('loads a valid golden set with at least 300 cases in at least 20 languages', () => {
    assert.deepEqual(errors, []);
    assert.ok(cases.length >= 300);
    assert.ok(new Set(cases.map((c) => c.lang)).size >= 20);
  });

  it('covers every language and every category', () => {
    const picked = stratifiedSample(cases, 40);
    assert.equal(picked.length, 40);
    assert.equal(new Set(picked.map((c) => c.id)).size, 40);
    assert.equal(new Set(picked.map((c) => c.lang)).size, new Set(cases.map((c) => c.lang)).size);
    assert.equal(
      new Set(picked.map((c) => c.category)).size,
      new Set(cases.map((c) => c.category)).size,
    );
  });

  it('is the same for the same seed whatever the input order', () => {
    const a = stratifiedSample(cases, 30, 's1').map((c) => c.id);
    const b = stratifiedSample([...cases].reverse(), 30, 's1').map((c) => c.id);
    assert.deepEqual(a, b);
    assert.notDeepEqual(
      a,
      stratifiedSample(cases, 30, 's2').map((c) => c.id),
    );
  });

  it('never returns more than there is', () => {
    assert.equal(stratifiedSample(cases.slice(0, 5), 50).length, 5);
    assert.throws(() => stratifiedSample(cases, 0));
  });
});

describe('resume', () => {
  it('re-runs errors and missing cases, and only re-judges a bad verdict', () => {
    const dir = path.join(temp, 'run');
    appendRow(dir, { id: 'a', status: 'scored', judge: { valid: true } });
    appendRow(dir, { id: 'b', status: 'error' });
    appendRow(dir, { id: 'c', status: 'scored', judge: { valid: false } });
    fs.appendFileSync(path.join(dir, 'results.jsonl'), '{"id":"d","sta');
    const rows = readRows(path.join(dir, 'results.jsonl'));
    const work = pendingWork(['a', 'b', 'c', 'd'], rows, { judge: true });
    assert.deepEqual(work.run, ['b', 'd']);
    assert.deepEqual(work.rejudge, ['c']);
    assert.deepEqual(pendingWork(['a', 'c'], rows).rejudge, []);
  });

  it('lets the last row of a case win', () => {
    const work = pendingWork(
      ['a'],
      [
        { id: 'a', status: 'error' },
        { id: 'a', status: 'scored' },
      ],
    );
    assert.deepEqual(work.run, []);
  });
});

describe('environment guards', () => {
  it('only targets the local stack', () => {
    assertLocalBase('https://claw.local/api/v1');
    assert.throws(() => assertLocalBase('https://claw-ai.co/api/v1'));
    assert.throws(() => assertLocalBase('https://claw.local.evil.example/api/v1'));
  });

  it('refuses ids that could carry SQL', () => {
    assert.equal(paidSearchUnits({ userId: "x' or '1'='1", providerId: 'abcdefghij' }), null);
    assert.equal(paidSearchUnits({ userId: 'abcdefghij', providerId: 'a;drop' }), null);
  });

  it('parses docker stats lines', () => {
    const stats = parseDockerStats('svc|415.8MiB / 52.95GiB|7.33%\nbig|1.5GiB / 8GiB|120%\nbad');
    assert.deepEqual(stats.svc, { memMiB: 415.8, cpuPct: 7.33 });
    assert.equal(stats.big.memMiB, 1536);
    assert.equal(stats.bad, undefined);
  });
});

describe('research signals', () => {
  it('reads rounds, providers and provider failures from a stored turn', () => {
    const r = extractResearch(
      {
        metadata: {
          research: {
            mode: 'SEARCH_THEN_FETCH',
            bundle: {
              items: [{}, {}],
              warnings: ['Provider Google / SerpAPI failed: HTTP 429', 'Fetch failed for x'],
              stats: { providersUsed: ['Ollama Web Search'], queries: ['a', 'b'], pagesRead: 3 },
            },
          },
        },
      },
      { metadata: { narration: [{ kind: 'search_done', params: { round: 2 } }] } },
    );
    assert.equal(r.ran, true);
    assert.equal(r.depth, 2);
    assert.equal(r.queries, 2);
    assert.deepEqual(r.providerFailures, ['Google / SerpAPI failed']);
  });

  it('does not double count a wrong decision as a depth miss', () => {
    const s = score(
      { expect: { research: 'yes', minDepth: 2 } },
      { ran: false, depth: 0, answer: '', citations: 0 },
    );
    assert.equal(s.kind, 'false_negative');
    assert.equal(s.checks.depth, true);
    assert.equal(s.pass, false);
  });
});

describe('stack health', () => {
  const clientThat = (answers) => ({
    api: async () => ({ ok: answers.shift() ?? true }),
  });
  let clock = 0;
  const timing = {
    now: () => clock,
    wait: async (ms) => {
      clock += ms;
    },
  };

  it('waits for two healthy probes in a row', async () => {
    clock = 0;
    const waited = await waitForStack(clientThat([false, true, true, false]), timing);
    assert.ok(waited > 0);
  });

  it('gives up after the bound instead of looping', async () => {
    clock = 0;
    await assert.rejects(
      waitForStack({ api: async () => ({ ok: false }) }, { ...timing, timeoutMs: 20_000 }),
      /not healthy/,
    );
  });

  it('retries a check the gateway answered for a missing service, and only that', async () => {
    const gateway = { ok: false, status: 502, body: '<html>502 Bad Gateway</html>' };
    const product = { ok: false, status: 502, body: '{"code":"FETCH_FAILED"}' };
    assert.equal(isGatewayFailure(gateway), true);
    assert.equal(isGatewayFailure(product), false);
    let waits = 0;
    const replies = [gateway, { ok: true, status: 200 }];
    const result = await retryThroughRestart(
      async () => replies.shift(),
      async () => {
        waits += 1;
      },
    );
    assert.equal(result.ok, true);
    assert.equal(waits, 1);
  });

  it('adds up restarts over resumed passes', () => {
    assert.deepEqual(addCounts({ a: 2 }, { a: 1, b: 3 }), { a: 3, b: 3 });
    assert.deepEqual(addCounts(undefined, { a: null }), { a: null });
  });

  it('recognises a quota refusal so the run stops instead of failing every case', () => {
    assert.equal(isQuotaError('send 429 {"code":"QUOTA_DAILY_EXCEEDED"}'), true);
    assert.equal(isQuotaError('send 429 throttled'), false);
    assert.equal(isQuotaError(undefined), false);
  });

  it('treats research that returned nothing as lost, a direct answer as not', () => {
    assert.equal(isEmptyResearch({ status: 'scored', researchRan: true, sources: 0 }), true);
    assert.equal(isEmptyResearch({ status: 'scored', researchRan: false, sources: 0 }), false);
    assert.equal(isEmptyResearch({ status: 'scored', researchRan: true, sources: 3 }), false);
  });
});
