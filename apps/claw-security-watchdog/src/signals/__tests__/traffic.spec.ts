/* eslint-disable security/detect-non-literal-fs-filename -- the path is a constant of this repository. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { RecentAttacks } from '../outbound/recent-attacks';
import { SecretLeakDetector } from '../secrets/secret-leak.detector';
import { SignalsTap } from '../signals-tap';
import { classifyClient } from '../traffic/bot-class';
import {
  classifyRateLimit,
  CONNECTION_BUDGET,
  edgeBudgetFor,
  GENERAL_BUDGET,
  ROUTE_BUDGETS,
} from '../traffic/rate-limit-budget';
import {
  FAKE_CRAWLER_COUNT,
  RATE_LIMIT_PRESSURE_COUNT,
  TrafficPressureDetector,
} from '../traffic/traffic-pressure.detector';
import {
  MAX_PENDING_ROWS,
  OTHER_ADDRESSES,
  TrafficRollup,
  type RollupRow,
} from '../traffic/traffic-rollup';
import { accessLine, edgeFields, NOW, VISITOR } from './fixtures';

const LOCATIONS = '../../../../../infra/nginx/locations.conf';

describe('rate-limit budgets', () => {
  it('knows every zone nginx limits requests with', () => {
    const text = readFileSync(fileURLToPath(new URL(LOCATIONS, import.meta.url)), 'utf8');
    const zones = new Set([...text.matchAll(/limit_req zone=(\w+)/g)].map((match) => match[1]));
    const known = new Set([
      ...ROUTE_BUDGETS.map((entry) => entry.budget),
      GENERAL_BUDGET,
      'claw_static',
      'claw_crawler',
    ]);
    expect([...zones].filter((zone) => !known.has(zone ?? ''))).toEqual([]);
  });

  it.each([
    ['POST', '/api/v1/auth/login', '-', 'auth_login'],
    ['POST', '/api/v1/auth/register', '-', 'auth_signup'],
    ['POST', '/api/v1/auth/refresh', '-', 'auth_routes'],
    ['GET', '/api/v1/auth/me', '-', GENERAL_BUDGET],
    ['POST', '/api/v1/chat-messages', '-', 'chat_send'],
    ['POST', '/api/v1/payments/checkout?x=1', '-', 'payment_writes'],
    ['GET', '/api/v1/payments/history', '-', GENERAL_BUDGET],
    ['GET', '/_next/static/chunks/a.js', '-', 'claw_static'],
    ['GET', '/en/pricing', 'verified', 'claw_crawler'],
    ['GET', '/api/v1/watchdog-check', '-', 'watchdog_check'],
    ['POST', '/api/v1/incidents/events', '-', 'incident_ingest'],
    ['GET', '/api/v1/incidents/me', '-', 'incident_ingest'],
  ])('%s %s (%s) spends %s', (method, path, verdict, budget) => {
    expect(edgeBudgetFor(method, path, verdict)).toBe(budget);
  });

  it('says which layer refused', () => {
    const limited = (edge: ReturnType<typeof edgeFields>): unknown =>
      classifyRateLimit(accessLine({ status: 429, edge }));
    const own = { upstreamStatus: '', upstreamAddr: '' };
    expect(limited(edgeFields({ ...own, limitReqStatus: 'REJECTED' }))).toEqual({
      budget: GENERAL_BUDGET,
      layer: 'edge',
    });
    expect(limited(edgeFields(own))).toEqual({ budget: CONNECTION_BUDGET, layer: 'connections' });
    expect(limited(edgeFields({ upstreamStatus: '429' }))).toEqual({
      budget: GENERAL_BUDGET,
      layer: 'service',
    });
    expect(classifyRateLimit(accessLine({ status: 200 }))).toBeNull();
  });
});

describe('classifyClient', () => {
  it.each([
    [{ crawlerVerdict: 'verified', crawlerClaimed: 'googlebot' }, 'verified-crawler', 'googlebot'],
    [{ crawlerVerdict: 'fake', crawlerClaimed: 'googlebot' }, 'fake-crawler', 'googlebot'],
    [{ crawlerVerdict: 'unchecked', crawlerClaimed: 'other' }, 'unchecked-crawler', 'other'],
    [{ userAgent: 'curl/8.4.0' }, 'automation', 'curl'],
    [{ userAgent: '-' }, 'automation', 'no user agent'],
    [{ userAgent: 'SomethingBot/1.0' }, 'automation', 'other bot'],
    [{}, 'browser', ''],
  ])('reads %o as %s', (line, botClass, name) => {
    expect(classifyClient(accessLine(line))).toEqual({ botClass, name });
  });
});

describe('TrafficPressureDetector', () => {
  it('reports an address once, when it reaches the 429 limit', () => {
    const detector = new TrafficPressureDetector();
    const results = Array.from({ length: RATE_LIMIT_PRESSURE_COUNT + 50 }, () =>
      detector.observeRateLimit(VISITOR, 'chat_send', NOW),
    );
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(results[RATE_LIMIT_PRESSURE_COUNT - 1]).toMatchObject({ kind: 'rate-limit-pressure' });
  });

  it('leaves a sign-in flood to its own detector', () => {
    const detector = new TrafficPressureDetector();
    const results = Array.from({ length: RATE_LIMIT_PRESSURE_COUNT }, () =>
      detector.observeRateLimit(VISITOR, 'auth_login', NOW),
    );
    expect(results.filter(Boolean)).toEqual([]);
  });

  it('forgets an old window', () => {
    const detector = new TrafficPressureDetector();
    for (let count = 1; count < FAKE_CRAWLER_COUNT; count += 1) {
      detector.observeFakeCrawler(VISITOR, 'googlebot', NOW);
    }
    expect(detector.observeFakeCrawler(VISITOR, 'googlebot', NOW + 2 * 3_600_000)).toBeNull();
  });
});

describe('TrafficRollup', () => {
  const key = { type: 'bot' as const, group: 'automation', name: 'curl', address: VISITOR };

  it('adds up one row per address and hour', () => {
    const rollup = new TrafficRollup();
    rollup.add(key, NOW);
    rollup.add(key, NOW + 1_000);
    rollup.add(key, NOW + 3_600_000);
    expect(rollup.drain().map((row) => row.count)).toEqual([2, 1]);
    expect(rollup.drain()).toEqual([]);
  });

  it('counts further addresses together once full', () => {
    const rollup = new TrafficRollup();
    for (let index = 0; index < MAX_PENDING_ROWS + 10; index += 1) {
      rollup.add({ ...key, address: `a${String(index)}` }, NOW);
    }
    const rows = rollup.drain();
    expect(rows.length).toBeLessThanOrEqual(MAX_PENDING_ROWS + 1);
    expect(rows.find((row) => row.address === OTHER_ADDRESSES)?.count).toBe(10);
  });

  it('keeps the counts when the write fails', async () => {
    const rollup = new TrafficRollup();
    rollup.add(key, NOW);
    await expect(
      rollup.flush(async () => {
        throw new Error('down');
      }),
    ).rejects.toThrow('down');
    const written: RollupRow[] = [];
    await rollup.flush(async (rows) => {
      written.push(...rows);
    });
    expect(written.map((row) => row.count)).toEqual([1]);
  });
});

describe('SignalsTap', () => {
  const tap = (): { tap: SignalsTap; rollup: TrafficRollup; attacks: RecentAttacks } => {
    const rollup = new TrafficRollup();
    const attacks = new RecentAttacks();
    const secrets = new SecretLeakDetector({ signingSecret: null, literals: [] });
    return { tap: new SignalsTap({ secrets, rollup, attacks }), rollup, attacks };
  };

  it('counts a 429 for the visitor and its budget', () => {
    const { tap: signals, rollup } = tap();
    signals.observeAccess(
      accessLine({ status: 429, method: 'POST', path: '/api/v1/auth/login' }),
      NOW,
      false,
    );
    expect(rollup.drain()).toMatchObject([
      { type: 'bot', group: 'browser', address: '' },
      { type: 'rate-limit', group: 'auth_login', address: VISITOR },
    ]);
  });

  it('does not count our own containers', () => {
    const { tap: signals, rollup } = tap();
    signals.observeAccess(accessLine({ remoteAddr: '172.18.0.9' }), NOW, false);
    expect(rollup.drain()).toEqual([]);
  });

  it('remembers an attack only when a service received it', () => {
    const { tap: signals, attacks } = tap();
    const refused = edgeFields({ upstreamAddr: '', upstreamStatus: '' });
    signals.observeAccess(accessLine({ edge: refused }), NOW, true);
    expect(attacks.latestWithin(NOW, 1_000)).toBeNull();
    signals.observeAccess(accessLine({ edge: edgeFields(), path: '/api/v1/x' }), NOW, true);
    expect(attacks.latestWithin(NOW, 1_000)).toMatchObject({ address: VISITOR });
  });

  it('returns a decoy hit', () => {
    const findings = tap().tap.observeAccess(accessLine({ path: '/backup/env.txt' }), NOW, false);
    expect(findings.map((finding) => finding.kind)).toEqual(['decoy-hit']);
  });
});
