/* eslint-disable security/detect-non-literal-regexp -- the test feeds escaped hostile text to RegExp on purpose */
import { describe, expect, it } from 'vitest';
import {
  buildEventsMatch,
  buildEventsPipeline,
  buildTextSearchPhrase,
  escapeRegex,
  literalMatch,
} from '../events-query';
import { buildHistoryMatch, buildHistoryPipeline } from '../history-query';
import {
  MAX_PAGE_SIZE,
  parseEventsQuery,
  parseHistoryQuery,
  parseInsightsWindow,
} from '../query-params';

const params = (query: string): URLSearchParams => new URLSearchParams(query);

describe('parseEventsQuery', () => {
  it('applies defaults', () => {
    expect(parseEventsQuery(params(''))).toEqual({
      q: null,
      severity: [],
      verdict: [],
      outcome: [],
      domain: [],
      source: null,
      kind: null,
      category: null,
      from: null,
      to: null,
      sort: 'detectedAt',
      order: 'desc',
      page: 1,
      pageSize: 25,
    });
  });

  it('reads every filter', () => {
    const query = parseEventsQuery(
      params(
        'q=nginx&severity=low,high&domain=network,log&source=1.2.3.4&kind=fail2ban-ban&category=monitoring-gap' +
          '&from=2026-12-01&to=2026-12-02T10:00:00Z&sort=severity&order=asc&page=3&pageSize=100',
      ),
    );
    expect(query).toMatchObject({
      q: 'nginx',
      severity: ['low', 'high'],
      domain: ['network', 'log'],
      source: '1.2.3.4',
      kind: 'fail2ban-ban',
      category: 'monitoring-gap',
      from: '2026-12-01T00:00:00.000Z',
      to: '2026-12-02T10:00:00.000Z',
      sort: 'severity',
      order: 'asc',
      page: 3,
      pageSize: 100,
    });
  });

  // Values the service itself stores, so its own facets and links must be able to filter on them.
  it.each([
    ['kind', 'attack-signature+unexpected-admin-access'],
    ['source', '/var/log/nginx/access.log'],
    ['source', '::1'],
    ['source', '2001:db8::7'],
    ['source', 'db-postgres:claw_auth'],
  ])('accepts %s %s', (name, value) => {
    const query = parseEventsQuery(new URLSearchParams({ [name]: value }));
    expect(query[name as 'kind' | 'source']).toBe(value);
  });

  it.each([
    ['source=%24where'],
    ['source=/var/log/*'],
    ['source=a%5Bb%5D'],
    ['kind=%2Bleading'],
    ['kind=a%20b'],
    [`source=/${'a'.repeat(256)}`],
    ['severity=urgent'],
    ['severity=low,,nope'],
    ['sort=summary'],
    ['sort=$where'],
    ['order=sideways'],
    ['category=other'],
    ['page=0'],
    ['page=-1'],
    ['page=1.5'],
    ['page=abc'],
    [`pageSize=${MAX_PAGE_SIZE + 1}`],
    ['pageSize=0'],
    ['from=yesterday'],
    ['to=2026-13-45'],
    ['from=2026-12-02&to=2026-12-01'],
    ['from=2026-12-01T99:00:00Z'],
    ['domain=a$ne'],
    ['domain=a{b}'],
    ['source=.*'],
    ['kind=(a|b)'],
    [`q=${'x'.repeat(201)}`],
  ])('rejects %s with 400', (query) => {
    expect(() => parseEventsQuery(params(query))).toThrowError(
      expect.objectContaining({ statusCode: 400 }) as Error,
    );
  });

  it('accepts a 200 character q and strips control characters', () => {
    expect(parseEventsQuery(params(`q=${'x'.repeat(200)}`)).q).toHaveLength(200);
    expect(parseEventsQuery(params(`q=${encodeURIComponent('a\u0000b\nc')}`)).q).toBe('a b c');
  });

  it('treats a blank q as no search', () => {
    expect(parseEventsQuery(params('q=%20%20')).q).toBeNull();
  });
});

describe('parseHistoryQuery and window', () => {
  it('parses history filters and sorts', () => {
    const query = parseHistoryQuery(
      params('state=silenced&severity=critical&sort=domain&from=2026-12-01'),
    );
    expect(query).toMatchObject({ state: 'silenced', severity: ['critical'], sort: 'domain' });
    expect(query.from).toBeInstanceOf(Date);
    expect(() => parseHistoryQuery(params('state=dead'))).toThrow();
    expect(() => parseHistoryQuery(params('sort=detectedAt'))).toThrow();
  });

  it('whitelists the insights window', () => {
    expect(parseInsightsWindow(params(''))).toBe('24h');
    expect(parseInsightsWindow(params('window=30d'))).toBe('30d');
    expect(() => parseInsightsWindow(params('window=1y'))).toThrow();
  });
});

describe('regex safety', () => {
  it('escapes every metacharacter so user text is only a literal', () => {
    const hostile = '.*+?^${}()|[]\\';
    const pattern = new RegExp(escapeRegex(hostile), 'i');
    expect(pattern.test(hostile)).toBe(true);
    expect(pattern.test('abc')).toBe(false);
    expect(new RegExp(escapeRegex('.*')).test('anything')).toBe(false);
  });

  it('never lets a regex-bomb run as a pattern', () => {
    const bomb = '(a+)+$';
    const started = Date.now();
    expect(new RegExp(escapeRegex(bomb), 'i').test(`${'a'.repeat(5_000)}!`)).toBe(false);
    expect(Date.now() - started).toBeLessThan(500);
    expect(literalMatch(bomb)).toEqual({ $regex: '\\(a\\+\\)\\+\\$', $options: 'i' });
  });

  it('quotes the text-index phrase so words cannot become operators', () => {
    expect(buildTextSearchPhrase('ssh -root "x" \\')).toBe('"ssh -root x"');
  });
});

describe('events pipeline', () => {
  const base = parseEventsQuery(params(''));

  it('puts user text only in escaped $regex values and operator-free equality', () => {
    const query = parseEventsQuery(params('q=%24where%3A1&source=1.2.3.4'));
    const match = JSON.stringify(buildEventsMatch(query, ['e1']));
    expect(match).toContain('"source":"1.2.3.4"');
    expect(match).toContain('\\\\$where:1');
    expect(match).not.toContain('"$where"');
    expect(match).toContain('"id":{"$in":["e1"]}');
  });

  it('builds date, domain, kind and category filters', () => {
    const match = buildEventsMatch(
      parseEventsQuery(
        params('domain=log,network&kind=os-auth&category=threat&from=2026-12-01&to=2026-12-02'),
      ),
    );
    const clauses = (match as { $and: Record<string, unknown>[] }).$and;
    expect(clauses).toContainEqual({
      detectedAt: { $gte: '2026-12-01T00:00:00.000Z', $lte: '2026-12-02T00:00:00.000Z' },
    });
    expect(clauses).toContainEqual({ domain: { $in: ['log', 'network'] } });
    expect(clauses).toContainEqual({ 'rawEvidence.kind': 'os-auth' });
    expect(clauses).toContainEqual({
      'rawEvidence.kind': { $nin: ['monitoring-gap', 'config-source-unavailable'] },
    });
  });

  it('an empty query matches everything', () => {
    expect(buildEventsMatch(base)).toEqual({});
  });

  it('is one bounded $facet with the page limit, skip and capped facets', () => {
    const pipeline = buildEventsPipeline(
      parseEventsQuery(params('page=3&pageSize=10&severity=high')),
    );
    const facet = pipeline.find((stage) => '$facet' in stage)?.['$facet'] as Record<
      string,
      Record<string, unknown>[]
    >;
    expect(Object.keys(facet)).toEqual([
      'items',
      'total',
      'severity',
      'domain',
      'source',
      'kind',
      'verdict',
      'outcome',
    ]);
    expect(facet['items']).toContainEqual({ $skip: 20 });
    expect(facet['items']).toContainEqual({ $limit: 10 });
    expect(facet['items']?.[0]).toEqual({ $match: { _sev: { $in: ['high'] } } });
    for (const name of ['domain', 'source', 'kind']) {
      expect(facet[name]).toContainEqual({ $limit: 20 });
    }
    // the severity facet ignores the severity filter so the counts stay navigable
    expect(facet['severity']?.[0]).not.toHaveProperty('$match');
  });

  it('sorts by the whitelisted field only', () => {
    const bySeverity = buildEventsPipeline(parseEventsQuery(params('sort=severity&order=asc')));
    const sort = (
      bySeverity.find((stage) => '$facet' in stage)?.['$facet'] as Record<string, unknown[]>
    )['items']?.[0];
    expect(sort).toEqual({ $sort: { _rank: 1, detectedAt: -1, _id: -1 } });
  });
});

describe('history pipeline', () => {
  it('filters, escapes the search and pages', () => {
    const query = parseHistoryQuery(
      params('q=%28a%29&domain=log&state=idle&severity=medium&page=2&pageSize=5'),
    );
    const match = JSON.stringify(buildHistoryMatch(query));
    expect(match).toContain('\\\\(a\\\\)');
    const pipeline = buildHistoryPipeline(query);
    const facet = pipeline.find((stage) => '$facet' in stage)?.['$facet'] as Record<
      string,
      unknown[]
    >;
    expect(facet['items']).toContainEqual({ $skip: 5 });
    expect(facet['items']).toContainEqual({ $limit: 5 });
    expect(Object.keys(facet)).toEqual(['items', 'total', 'domain', 'state', 'severity']);
  });
});
