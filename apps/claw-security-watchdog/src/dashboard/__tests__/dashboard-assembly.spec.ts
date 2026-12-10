import { describe, expect, it } from 'vitest';
import { SIGNATURE_FAMILIES } from '../../watchers/log/signatures/signature-families.constants';
import {
  assembleDashboard,
  assembleFamilies,
  assembleFunnel,
  assembleHourOfDay,
  assembleNeedsAttention,
  assembleTimeToAcknowledge,
  assembleTopAttackers,
} from '../dashboard-assembly';
import type { AttackCategory } from '../../watchers/log/signatures/signature.types';
import { emptyDashboardRaw } from './support/empty-dashboard-raw';

const NOW = new Date('2026-12-10T12:30:00.000Z');

describe('assembleFunnel', () => {
  it('narrows attack requests down to the served ones', () => {
    expect(
      assembleFunnel([
        { outcome: 'refused-at-edge', count: 50 },
        { outcome: 'rate-limited', count: 10 },
        { outcome: 'refused', count: 5 },
        { outcome: 'not-found', count: 4 },
        { outcome: 'redirected', count: 3 },
        { outcome: 'served', count: 2 },
        { outcome: 'server-error', count: 1 },
        { outcome: 'unknown', count: 1 },
      ]),
    ).toEqual({ attackRequests: 76, refusedAtEdge: 50, reachedApp: 16, served: 2 });
  });

  it('counts an unrecognised outcome as having reached the app', () => {
    expect(assembleFunnel([{ outcome: 'something-new', count: 3 }])).toEqual({
      attackRequests: 3,
      refusedAtEdge: 0,
      reachedApp: 3,
      served: 0,
    });
  });

  it('is all zero with no events', () => {
    expect(assembleFunnel([])).toEqual({
      attackRequests: 0,
      refusedAtEdge: 0,
      reachedApp: 0,
      served: 0,
    });
  });
});

describe('assembleTopAttackers', () => {
  const row = (index: number): Parameters<typeof assembleTopAttackers>[0][number] => ({
    source: `192.0.2.${index}`,
    requests: 100 - index,
    lastSeenAt: '2026-12-10T10:00:00.000Z',
    outcomes: [{ outcome: 'served', count: 1 }],
  });

  it('keeps ten, with the outcome mix and the ban state', () => {
    const result = assembleTopAttackers(
      Array.from({ length: 12 }, (_, index) => row(index + 1)),
      ['192.0.2.2'],
    );
    expect(result).toHaveLength(10);
    expect(result[0]).toEqual({
      source: '192.0.2.1',
      requests: 99,
      outcomes: { served: 1 },
      banned: false,
      lastSeenAt: '2026-12-10T10:00:00.000Z',
    });
    expect(result[1]?.banned).toBe(true);
  });

  it('merges unrecognised outcomes into unknown', () => {
    const [attacker] = assembleTopAttackers(
      [
        {
          ...row(1),
          outcomes: [
            { outcome: 'unknown', count: 2 },
            { outcome: 7, count: 3 },
          ],
        },
      ],
      [],
    );
    expect(attacker?.outcomes).toEqual({ unknown: 5 });
  });
});

describe('assembleFamilies', () => {
  it('keeps the eight biggest families and folds the rest into other', () => {
    const rows = Array.from({ length: 11 }, (_, index) => ({
      index: 23,
      family: `family-${index}`,
      count: 100 - index,
    }));
    const { names, timeline } = assembleFamilies('24h', NOW, rows);
    expect(names).toHaveLength(9);
    expect(names[0]).toBe('family-0');
    expect(names.at(-1)).toBe('other');
    expect(timeline).toHaveLength(24);
    expect(timeline[23]?.counts['other']).toBe(92 + 91 + 90);
    expect(Object.keys(timeline[0]?.counts ?? {})).toEqual(names);
    expect(timeline[0]?.counts['family-0']).toBe(0);
  });

  it('has no "other" when everything fits, and aligns bucket starts', () => {
    const { names, timeline } = assembleFamilies('24h', NOW, [
      { index: 0, family: 'traversal', count: 2 },
    ]);
    expect(names).toEqual(['traversal']);
    expect(timeline[0]).toEqual({
      bucketStart: '2026-12-09T13:00:00.000Z',
      counts: { traversal: 2 },
    });
  });

  it.each([
    ['24h', 24],
    ['7d', 28],
    ['30d', 30],
  ] as const)('%s has %i buckets', (window, size) => {
    expect(assembleFamilies(window, NOW, []).timeline).toHaveLength(size);
  });

  it.each(SIGNATURE_FAMILIES.map(({ category, name }) => [category, name]))(
    'shows the signature category %s as "%s"',
    (category, name) => {
      expect(
        assembleFamilies('24h', NOW, [{ index: 0, family: category, count: 1 }]).names,
      ).toEqual([name]);
    },
  );

  it('has a name for every signature category, and keeps a probe family name as it is', () => {
    const categories: Record<AttackCategory, true> = {
      sqli: true,
      xss: true,
      'path-traversal': true,
      'command-injection': true,
      ssrf: true,
      jndi: true,
      'template-injection': true,
      'php-wrapper': true,
      nosql: true,
      crlf: true,
      'prototype-pollution': true,
      'known-cve': true,
    };
    for (const category of Object.keys(categories)) {
      const [name] = assembleFamilies('24h', NOW, [{ index: 0, family: category, count: 1 }]).names;
      expect(name).not.toBe(category);
    }
    const probe = 'Vite dev-server file read';
    expect(assembleFamilies('24h', NOW, [{ index: 0, family: probe, count: 1 }]).names).toEqual([
      probe,
    ]);
  });

  it('drops rows outside the window and names a blank or non-text family unknown', () => {
    const { names, timeline } = assembleFamilies('24h', NOW, [
      { index: -1, family: 'early', count: 1 },
      { index: 24, family: 'late', count: 1 },
      { index: 1, family: '', count: 2 },
      { index: 1, family: null, count: 3 },
    ]);
    expect(names).toContain('unknown');
    expect(timeline[1]?.counts['unknown']).toBe(5);
    const total = timeline.flatMap((bucket) => Object.values(bucket.counts));
    expect(total.reduce((sum, count) => sum + count, 0)).toBe(5);
  });

  it('merges a family literally called other, and caps and redacts hostile names', () => {
    const { names, timeline } = assembleFamilies('24h', NOW, [
      { index: 0, family: 'other', count: 4 },
      { index: 0, family: '__proto__', count: 1 },
      { index: 0, family: `token=abc123 ${'x'.repeat(500)}`, count: 1 },
    ]);
    expect(names.filter((name) => name === 'other')).toHaveLength(1);
    expect(timeline[0]?.counts['other']).toBe(4);
    expect(Object.hasOwn(timeline[0]?.counts ?? {}, '__proto__')).toBe(true);
    expect(names.join(' ')).not.toContain('abc123');
    expect(Math.max(...names.map((name) => name.length))).toBeLessThanOrEqual(80);
  });
});

describe('assembleHourOfDay', () => {
  it('returns 24 UTC hours and ignores an unreadable time', () => {
    const hours = assembleHourOfDay([
      { hour: 0, count: 3 },
      { hour: 23, count: 4 },
      { hour: null, count: 9 },
    ]);
    expect(hours).toHaveLength(24);
    expect(hours[0]).toBe(3);
    expect(hours[23]).toBe(4);
    expect(hours.reduce((sum, count) => sum + count, 0)).toBe(7);
  });
});

describe('assembleNeedsAttention', () => {
  const seen = new Date('2026-12-10T09:00:00.000Z');

  it('reports the worst outcome folded into the alert', () => {
    const [item] = assembleNeedsAttention([
      {
        _id: 'a1',
        kind: 'attack-signature',
        source: '192.0.2.1',
        outcome: 'refused',
        outcomeCounts: { refused: 9, served: 1 },
        explanation: 'Traversal',
        lastSeenAt: seen,
      },
    ]);
    expect(item).toEqual({
      id: 'a1',
      kind: 'attack-signature',
      source: '192.0.2.1',
      outcome: 'served',
      explanation: 'Traversal',
      lastSeenAt: seen.toISOString(),
    });
  });

  it('handles a gap alert with no outcome, kind or source', () => {
    expect(assembleNeedsAttention([{ _id: 'a2', createdAt: seen }])).toEqual([
      {
        id: 'a2',
        kind: 'unknown',
        source: null,
        outcome: null,
        explanation: '',
        lastSeenAt: seen.toISOString(),
      },
    ]);
  });

  it('redacts the explanation before cutting it', () => {
    const secret = 's3cr3t'.repeat(10);
    const [item] = assembleNeedsAttention([
      { _id: 'a3', explanation: `${'x'.repeat(480)} password=${secret}` },
    ]);
    expect(item?.explanation).not.toContain('s3cr3t');
    expect(item?.explanation.length).toBeLessThanOrEqual(500);
  });

  it('keeps at most twenty', () => {
    const rows = Array.from({ length: 30 }, (_, index) => ({ _id: `a${index}` }));
    expect(assembleNeedsAttention(rows)).toHaveLength(20);
  });
});

describe('assembleTimeToAcknowledge', () => {
  const after = (minutes: number): { createdAt: Date; acknowledgedAt: Date } => ({
    createdAt: NOW,
    acknowledgedAt: new Date(NOW.getTime() + minutes * 60_000),
  });

  it('takes the median of an odd and an even sample', () => {
    expect(assembleTimeToAcknowledge([after(30), after(1), after(5)])).toEqual({
      medianMinutes: 5,
      count: 3,
    });
    expect(assembleTimeToAcknowledge([after(1), after(2), after(4), after(100)])).toEqual({
      medianMinutes: 3,
      count: 4,
    });
  });

  it('is null with nothing usable', () => {
    expect(assembleTimeToAcknowledge([after(-5), { createdAt: NOW }])).toEqual({
      medianMinutes: null,
      count: 0,
    });
  });
});

describe('assembleDashboard', () => {
  it('has the contract shape with no data', () => {
    const result = assembleDashboard('7d', NOW, emptyDashboardRaw());
    expect(Object.keys(result)).toEqual([
      'window',
      'funnel',
      'topAttackers',
      'families',
      'hourOfDay',
      'needsAttention',
      'timeToAcknowledge',
      'selfTest',
    ]);
    expect(result.window).toBe('7d');
    expect(result.families.names).toEqual([]);
  });
});
