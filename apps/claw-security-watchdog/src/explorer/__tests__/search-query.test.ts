/* eslint-disable security/detect-non-literal-regexp -- the test runs the escaped output as a pattern on purpose */
import { describe, expect, it } from 'vitest';
import { ACTIONS_SEARCH_SCHEMA, buildActionsPipeline } from '../actions-query';
import { ALERTS_SEARCH_SCHEMA, buildAlertsPipeline } from '../alerts-query';
import { buildEventsMatch, buildEventsPipeline, textPhaseTerm } from '../events-query';
import { parseActionsQuery, parseAlertsQuery, parseEventsQuery } from '../query-params';
import { buildTermClause, MAX_SEARCH_TERMS, parseSearchTerms } from '../search-query';

const params = (values: Record<string, string>): URLSearchParams => new URLSearchParams(values);
const terms = (text: string): [string | null, string, boolean][] =>
  parseSearchTerms(text).map((term) => [term.field, term.value, term.negated]);

describe('parseSearchTerms', () => {
  it('splits words, phrases, fields and negations', () => {
    expect(terms('ssh "root login" source:1.2.3.4 -kind:attack -"a b" ip:"::1"')).toEqual([
      [null, 'ssh', false],
      [null, 'root login', false],
      ['source', '1.2.3.4', false],
      ['kind', 'attack', true],
      [null, 'a b', true],
      ['ip', '::1', false],
    ]);
  });

  it('keeps unknown fields, empty values and lone dashes as literal text', () => {
    expect(terms('$where:1 password:x source: - ""')).toEqual([
      [null, '$where:1', false],
      [null, 'password:x', false],
      [null, 'source:', false],
      [null, '-', false],
    ]);
  });

  it('survives unterminated quotes and hostile punctuation', () => {
    expect(terms('"never closed')).toEqual([[null, 'never closed', false]]);
    expect(terms('a"b')).toEqual([[null, 'a"b', false]]);
    expect(parseSearchTerms(null)).toEqual([]);
    expect(terms('   ')).toEqual([]);
  });

  it(`refuses more than ${MAX_SEARCH_TERMS} terms, through every dataset parser`, () => {
    const q = Array.from({ length: MAX_SEARCH_TERMS + 1 }, (_, index) => `t${index}`).join(' ');
    for (const parse of [parseEventsQuery, parseAlertsQuery, parseActionsQuery]) {
      expect(() => parse(params({ q }))).toThrowError(
        expect.objectContaining({ statusCode: 400 }) as Error,
      );
    }
    expect(parseSearchTerms(q.slice(0, q.lastIndexOf(' ')))).toHaveLength(MAX_SEARCH_TERMS);
  });

  it('makes every value an escaped literal: no ReDoS and no operator', () => {
    const [term] = parseSearchTerms('source:(a+)+$');
    const clause = buildTermClause(term!, ALERTS_SEARCH_SCHEMA);
    const { $regex } = (clause as { $or: { source: { $regex: string } }[] }).$or[0]!.source;
    const started = Date.now();
    expect(new RegExp($regex).test(`${'a'.repeat(5_000)}!`)).toBe(false);
    expect(new RegExp($regex).test('(a+)+$')).toBe(true);
    expect(Date.now() - started).toBeLessThan(500);
    const match = JSON.stringify(
      buildEventsMatch(parseEventsQuery(params({ q: 'domain:{"$ne":null}' }))),
    );
    expect(match).not.toContain('"$ne"');
  });

  it('anchors enum fields, negates with $nor and falls back to text for a missing field', () => {
    const [domain, negated] = parseSearchTerms('domain:log -verdict:attack');
    expect(buildTermClause(domain!, ALERTS_SEARCH_SCHEMA)).toEqual({
      $or: [{ domain: { $regex: '^log$', $options: 'i' } }],
    });
    expect(buildTermClause(negated!, ALERTS_SEARCH_SCHEMA)).toEqual({
      $nor: [{ _verdict: { $regex: '^attack$', $options: 'i' } }],
    });
    // actions have no verdict: the term is searched as the text it is
    expect(buildTermClause(negated!, ACTIONS_SEARCH_SCHEMA)).toMatchObject({
      $nor: [{ justification: { $regex: 'verdict:attack' } }, {}, {}],
    });
  });
});

describe('events search placement and verdict filter', () => {
  it('matches stored fields before and computed fields after classification', () => {
    const pipeline = buildEventsPipeline(
      parseEventsQuery(params({ q: 'ssh verdict:incident -severity:low' })),
    );
    expect(JSON.stringify(pipeline[0])).not.toContain('_verdict');
    expect(JSON.stringify(pipeline[2])).toContain('_verdict');
    expect(JSON.stringify(pipeline[2])).toContain('_sev');
  });

  it('uses the text index only for one plain term', () => {
    expect(textPhaseTerm('ssh')).toBe('ssh');
    expect(textPhaseTerm('"a b"')).toBe('a b');
    for (const q of ['a b', '-a', 'source:a', null]) expect(textPhaseTerm(q)).toBeNull();
  });

  it('filters by verdict everywhere except its own facet', () => {
    const query = parseEventsQuery(params({ verdict: 'incident,attack', severity: 'high' }));
    const facet = buildEventsPipeline(query).at(-1)?.['$facet'] as Record<string, unknown[]>;
    expect(JSON.stringify(facet['items'])).toContain('"_verdict":{"$in":["incident","attack"]}');
    expect(JSON.stringify(facet['severity'])).toContain('_verdict":{"$in"');
    expect(JSON.stringify(facet['verdict'])).not.toContain('_verdict":{"$in"');
    expect(() => parseEventsQuery(params({ verdict: 'bad' }))).toThrow();
  });
});

describe('alerts and actions queries', () => {
  it('parses alert filters with unacknowledged as the default', () => {
    expect(parseAlertsQuery(params({}))).toMatchObject({
      acknowledged: 'false',
      sort: 'createdAt',
      order: 'desc',
      pageSize: 25,
    });
    expect(
      parseAlertsQuery(
        params({ severity: 'high,low', status: 'stored', acknowledged: 'all', sort: 'lastSeenAt' }),
      ),
    ).toMatchObject({ severity: ['high', 'low'], status: ['stored'], acknowledged: 'all' });
  });

  it.each([
    { severity: 'critical' },
    { status: 'sent' },
    { acknowledged: 'maybe' },
    { sort: 'explanation' },
    { pageSize: '101' },
    { domain: 'a$b' },
    { verdict: 'x' },
    { from: 'nope' },
  ] as Record<string, string>[])('refuses alert params %o', (values) => {
    expect(() => parseAlertsQuery(params(values))).toThrowError(
      expect.objectContaining({ statusCode: 400 }) as Error,
    );
  });

  it('refuses an unknown action outcome', () => {
    expect(() => parseActionsQuery(params({ outcome: 'DONE' }))).toThrow();
    expect(parseActionsQuery(params({ outcome: 'FAILED' })).outcome).toEqual(['FAILED']);
  });

  it('builds bounded pipelines whose facets ignore their own filter', () => {
    const alerts = buildAlertsPipeline(
      parseAlertsQuery(
        params({
          severity: 'high',
          sort: 'severity',
          page: '2',
          pageSize: '10',
          q: 'x',
          from: '2026-12-01',
          to: '2026-12-02',
        }),
      ),
    );
    const facet = alerts.at(-1)?.['$facet'] as Record<string, unknown[]>;
    expect(facet['items']).toContainEqual({ $skip: 10 });
    expect(facet['items']).toContainEqual({ $limit: 10 });
    expect(JSON.stringify(facet['severity'])).not.toContain('"$in":["high"]');
    expect(JSON.stringify(facet['domain'])).toContain('"$in":["high"]');
    expect(alerts[0]).toMatchObject({
      $match: { $and: [{ acknowledged: false }, { 'campaign.noise': { $ne: true } }, {}] },
    });

    const actions = buildActionsPipeline(
      parseActionsQuery(params({ domain: 'network', order: 'asc', from: '2026-12-01', q: 'ban' })),
    );
    const actionFacet = actions.at(-1)?.['$facet'] as Record<string, unknown[]>;
    expect(JSON.stringify(actionFacet['domain'])).not.toContain('"$in":["network"]');
    expect(JSON.stringify(actionFacet['outcome'])).toContain('"$in":["network"]');
    expect(actionFacet['items']).toContainEqual({ $sort: { decidedAt: 1, _id: 1 } });
  });

  it('sorts alerts by lastSeenAt and drops the acknowledged match for all', () => {
    const pipeline = buildAlertsPipeline(
      parseAlertsQuery(params({ acknowledged: 'all', noise: 'all', sort: 'lastSeenAt' })),
    );
    expect(pipeline[0]).toHaveProperty('$addFields');
    const facet = pipeline.at(-1)?.['$facet'] as Record<string, unknown[]>;
    expect(facet['items']).toContainEqual({ $sort: { _lastSeen: -1, _id: -1 } });
  });
});
