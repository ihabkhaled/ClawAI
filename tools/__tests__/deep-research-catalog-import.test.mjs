// The probe-results import script: rows.jsonl of the probe tool to the JSON the admin API takes.
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  batchesOf,
  buildImport,
  probeVerdictOf,
  routeOfSite,
} from '../../scripts/qa/deep-research-catalog-import.mjs';

const ROWS = [
  { kind: 'run', label: 'T1' },
  {
    kind: 'probe',
    site: 'a.example.com',
    method: 'M3',
    route: 'rss',
    what: 'feed',
    url: 'https://a.example.com/feed',
    httpStatus: 200,
    outcome: 'READ',
    textChars: 5000,
    ms: 120,
    reads: ['home'],
    class: 'FEED',
    reason: null,
  },
  {
    kind: 'probe',
    site: 'a.example.com',
    method: 'M1',
    route: 'plain',
    what: 'home',
    url: 'https://a.example.com/',
    httpStatus: 200,
    outcome: 'READ',
    textChars: 900,
    ms: 80,
    reads: ['home'],
    class: 'LIVE',
  },
  {
    kind: 'probe',
    site: 'a.example.com',
    method: 'M2',
    route: 'fetch-route',
    what: 'search',
    url: null,
    outcome: 'SKIPPED',
    reason: 'no fetch route',
  },
  {
    kind: 'site',
    site: 'a.example.com',
    verdict: 'READ_FEED',
    probedAt: '2026-12-17T01:00:00.000Z',
    pageText: 'must never be copied',
  },
  {
    kind: 'probe',
    site: 'b.example.org',
    method: 'M1',
    route: 'plain',
    what: 'home',
    url: 'https://b.example.org/',
    httpStatus: 403,
    outcome: 'BLOCKED',
    reason: 'x'.repeat(900),
    reads: [],
    class: null,
  },
  { kind: 'site', site: 'b.example.org', verdict: 'BLOCKED' },
  { kind: 'site', site: 'c.example.net', verdict: 'GREAT' },
  'not json',
];

describe('buildImport', () => {
  const body = buildImport(
    ROWS.map((row) => (typeof row === 'string' ? row : JSON.stringify(row))).join('\n'),
    { vantage: 'dev', runId: 'r1' },
  );

  test('one entry per site with a known verdict, and a bad row or an unknown verdict is skipped', () => {
    assert.deepEqual(
      body.sites.map((site) => site.domain),
      ['a.example.com', 'b.example.org'],
    );
    assert.equal(body.runId, 'r1');
    assert.equal(body.vantage, 'dev');
  });

  test('route, feed and probe rows carry over; a skipped probe does not', () => {
    const a = body.sites[0];
    assert.equal(a.route, 'LIVE');
    assert.equal(a.feedUrl, 'https://a.example.com/feed');
    assert.deepEqual(
      a.probes.map((probe) => [probe.method, probe.verdict]),
      [
        ['M3', 'READ_FEED'],
        ['M1', 'READ_LIVE'],
      ],
    );
    assert.equal(a.probes[0].latencyMs, 120);
  });

  test('page text and long reasons never travel', () => {
    assert.ok(!JSON.stringify(body).includes('must never be copied'));
    assert.equal(body.sites[1].probes[0].reason.length, 300);
    assert.equal(body.sites[1].probes[0].verdict, 'BLOCKED');
  });

  test('batches of at most the size', () => {
    const many = {
      runId: 'r',
      vantage: 'dev',
      sites: Array.from({ length: 5 }, (_v, i) => ({ domain: `s${i}.example.com` })),
    };
    assert.deepEqual(
      batchesOf(many, 2).map((call) => call.sites.length),
      [2, 2, 1],
    );
  });
});

describe('verdict mapping', () => {
  test('probe outcomes', () => {
    assert.equal(probeVerdictOf({ outcome: 'READ', class: 'API' }), 'READ_API');
    assert.equal(probeVerdictOf({ outcome: 'THIN' }), 'METADATA_ONLY');
    assert.equal(probeVerdictOf({ outcome: 'ROBOTS' }), 'BLOCKED');
    assert.equal(probeVerdictOf({ outcome: 'ERROR' }), 'DEAD');
    assert.equal(probeVerdictOf({ outcome: 'SKIPPED' }), null);
    assert.equal(probeVerdictOf({ method: 'M5', snippet: true, outcome: 'READ' }), 'SNIPPET_ONLY');
  });

  test('site routes', () => {
    assert.equal(routeOfSite([], 'ARCHIVED'), 'ARCHIVE');
    assert.equal(routeOfSite([], 'SNIPPET_ONLY'), 'SNIPPET');
    assert.equal(
      routeOfSite(
        [
          { class: 'API', reads: ['home'] },
          { class: 'FEED', reads: ['home'] },
        ],
        'READ_API',
      ),
      'API',
    );
    assert.equal(routeOfSite([], 'DEAD'), null);
  });
});
