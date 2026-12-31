import { describe, expect, it } from 'vitest';
import {
  DEEP_RESEARCH_LANGUAGES,
  DeepResearchDateScope,
  DeepResearchLanguageScope,
} from '@claw/shared-types';

import { startDeepJobSchema } from '../dto/deep-job.dto';
import { verifiedSourceTypeOf } from '../utilities/deep-job-sources.utility';
import { isPlateau, roundRecordOf } from '../utilities/deep-gaps.utility';
import { emptyPlanState, planStateOf } from '../utilities/deep-job-plan-state.utility';
import { engineFiltersOf } from '../utilities/deep-job-query-spec.utility';
import { emptySearchPhase, noteQuery } from '../utilities/deep-job-search-phase.utility';
import {
  dateWindowOf,
  isOutsideWindow,
  scopeOf,
  wantedLanguagesOf,
} from '../utilities/deep-research-scope.utility';
import { routeEngines } from '../utilities/deep-routing.utility';
import { agreementsOf, conflictCountOf } from '../utilities/deep-source-agreement.utility';
import {
  braveFreshnessOf,
  googleDateRangeOf,
} from '../../search/utilities/search-date-filter.utility';
import { searchCacheKey } from '../../search/utilities/search-cache-key.utility';
import type { DeepJobEngine, DeepJobQueryAnswer } from '../types/deep-discovery.types';
import type { DeepJobHit } from '../types/deep-research.types';

const NOW = new Date('2026-06-15T12:00:00Z');

describe('language scope', () => {
  it('asks for nothing extra in automatic, and names the languages otherwise', () => {
    expect(scopeOf({ languageScope: DeepResearchLanguageScope.AUTOMATIC })).toBeUndefined();
    expect(wantedLanguagesOf(undefined, 'ar')).toBeNull();
    expect(wantedLanguagesOf({ languageScope: DeepResearchLanguageScope.SINGLE }, 'ar')).toEqual([
      'ar',
    ]);
    expect(
      wantedLanguagesOf(
        { languageScope: DeepResearchLanguageScope.CHOSEN, languages: ['sw', 'sw', 'fr'] },
        'ar',
      ),
    ).toEqual(['sw', 'fr']);
    const all = wantedLanguagesOf({ languageScope: DeepResearchLanguageScope.ALL }, 'ar') ?? [];
    expect(all.length).toBeGreaterThanOrEqual(50);
    expect(all[0]).toBe('ar');
  });

  it('offers only languages the platform knows', () => {
    const names = new Intl.DisplayNames(['en'], { type: 'language', fallback: 'none' });
    expect(DEEP_RESEARCH_LANGUAGES.filter((tag) => names.of(tag) === undefined)).toEqual([]);
  });

  it('survives the stored plan state', () => {
    const scope = { languageScope: DeepResearchLanguageScope.ALL };
    expect(planStateOf({ ...emptyPlanState(), scope }).scope).toEqual(scope);
  });

  it('is refused by the start unless it is complete', () => {
    const start = (extra: object): boolean =>
      startDeepJobSchema.safeParse({ topic: 'a topic to research', ...extra }).success;
    expect(start({ languageScope: 'CHOSEN' })).toBe(false);
    expect(start({ languageScope: 'CHOSEN', researchLanguages: ['de'] })).toBe(true);
    expect(start({ researchLanguages: ['de'] })).toBe(false);
    expect(start({ dateScope: 'CUSTOM' })).toBe(false);
    expect(start({ dateScope: 'CUSTOM', dateFrom: '2026-02-01', dateTo: '2026-01-01' })).toBe(
      false,
    );
    expect(start({ dateScope: 'CUSTOM', dateFrom: '2026-01-01' })).toBe(true);
    expect(start({ dateFrom: '2026-01-01' })).toBe(false);
  });
});

describe('date scope', () => {
  it('follows the person, whatever the planner inferred', () => {
    const hint = { recency: 'day' as const, eventDate: null };
    expect(dateWindowOf({ dateScope: DeepResearchDateScope.ALL_TIME }, hint, NOW)).toBeNull();
    expect(dateWindowOf({ dateScope: DeepResearchDateScope.WEEK }, hint, NOW)).toEqual({
      from: '2026-06-08',
      to: null,
      strict: true,
    });
  });

  it('gives a historical event no window and a recent one a lead-up', () => {
    expect(dateWindowOf(undefined, { recency: 'week', eventDate: '1956-10-29' }, NOW)).toBeNull();
    expect(dateWindowOf(undefined, { recency: 'week', eventDate: '2026-06-01' }, NOW)).toEqual({
      from: '2026-05-02',
      to: null,
      strict: false,
    });
    expect(dateWindowOf(undefined, { recency: 'all', eventDate: null }, NOW)).toBeNull();
  });

  it('drops a dated hit outside only a window the person set', () => {
    const old = new Date('2020-01-01T00:00:00Z');
    const window = { from: '2026-01-01', to: null, strict: true };
    expect(isOutsideWindow(old, window)).toBe(true);
    expect(isOutsideWindow(null, window)).toBe(false);
    expect(isOutsideWindow(old, { ...window, strict: false })).toBe(false);
  });

  it('reaches the engines and keeps its own cache entry', () => {
    const window = { from: '2026-01-05', to: '2026-02-01', strict: true };
    expect(engineFiltersOf(undefined, window)).toEqual({
      publishedFrom: '2026-01-05',
      publishedTo: '2026-02-01',
    });
    expect(googleDateRangeOf(window)).toBe('cdr:1,cd_min:01/05/2026,cd_max:02/01/2026');
    expect(braveFreshnessOf({ from: '2026-01-05', to: null }, '2026-06-15')).toBe(
      '2026-01-05to2026-06-15',
    );
    expect(searchCacheKey('q', ['p'], 10, null, 0, window)).not.toBe(
      searchCacheKey('q', ['p'], 10),
    );
  });
});

const engine = (id: string, callPriceMicroUsd = 0): DeepJobEngine =>
  ({ row: { id }, callPriceMicroUsd, bookedPriceMicroUsd: 0, priced: true }) as DeepJobEngine;

describe('adaptive routing', () => {
  const engines = ['a', 'b', 'c', 'd', 'e'].map((id) => engine(id));
  const stats = {
    a: { sent: 10, answered: 10, unique: 40, ms: 5_000 },
    b: { sent: 10, answered: 10, unique: 20, ms: 5_000 },
    c: { sent: 10, answered: 2, unique: 2, ms: 90_000 },
    d: { sent: 10, answered: 10, unique: 0, ms: 5_000 },
    e: { sent: 10, answered: 10, unique: 1, ms: 5_000 },
  };
  const route = (sent: number) =>
    routeEngines({ engines, stats, sent, sampleQueries: 4, perQuery: 2 });

  it('samples every row first', () => {
    expect(route(0).asked).toHaveLength(5);
  });

  it('then asks the best rows and one other in turn, keeping the rest as a fallback', () => {
    const first = route(6);
    const second = route(7);
    expect(first.asked.map((entry) => entry.row.id).slice(0, 2)).toEqual(['a', 'b']);
    expect(first.asked).toHaveLength(3);
    expect(first.asked[2]?.row.id).not.toBe(second.asked[2]?.row.id);
    expect([...first.asked, ...first.rest]).toHaveLength(5);
  });
});

const hit = (url: string, host: string): DeepJobHit =>
  ({ url, canonicalKey: url, host }) as DeepJobHit;

const answerOf = (hits: DeepJobHit[]): DeepJobQueryAnswer => ({
  hits,
  sent: 1,
  answered: 1,
  cached: 0,
  engines: ['a'],
  rateLimited: false,
  allowanceRefused: false,
  moneyRefused: false,
  byEngine: [{ rowId: 'a', sent: 1, answered: 1, keys: hits.map((h) => h.canonicalKey), ms: 5 }],
});

describe('new sites and engine yield', () => {
  it('counts searches that bring pages but no new website', () => {
    const phase = emptySearchPhase(0, emptyPlanState());
    const keys = new Set<string>();
    const hosts = new Set<string>(['one.test']);
    noteQuery(phase, answerOf([hit('u1', 'one.test')]), keys, 'en', hosts);
    noteQuery(phase, answerOf([hit('u2', 'one.test')]), keys, 'en', hosts);
    expect(phase.drySiteQueries).toBe(2);
    expect(phase.dryQueries).toBe(0);
    noteQuery(phase, answerOf([hit('u3', 'two.test')]), keys, 'en', hosts);
    expect(phase.drySiteQueries).toBe(0);
    expect(phase.engines['a']).toMatchObject({ sent: 3, answered: 3, unique: 3 });
  });
});

const claim = 'The central bank raised the policy interest rate';

describe('primary and corroboration marking', () => {
  it('marks different sites that agree, and different figures apart, never a copy', () => {
    const found = agreementsOf([
      { id: 1, host: 'a.test', text: `${claim} to 27 percent` },
      { id: 2, host: 'b.test', text: `${claim} to 27 percent on Thursday` },
      { id: 3, host: 'c.test', text: `${claim} to 19 percent` },
      { id: 4, host: 'd.test', text: `${claim} to 27 percent`, originId: 1 },
      { id: 5, host: 'a.test', text: `${claim} to 27 percent` },
    ]);
    expect(found.corroboratedBy.get(1)).toEqual([2]);
    expect(found.differsFrom.get(3)).toContain(1);
    expect(conflictCountOf(found)).toBeGreaterThan(0);
  });

  it('stops follow-up rounds only when nothing meaningful was added', () => {
    const now = roundRecordOf(
      [
        { host: 'a.test', text: 'x' },
        { host: 'b.test', text: 'y' },
      ],
      1,
    );
    expect(isPlateau(undefined, now, 1)).toBe(false);
    expect(isPlateau(now, now, 1)).toBe(true);
    expect(isPlateau(now, now, 0)).toBe(false);
    expect(isPlateau({ ...now, sites: 1 }, now, 1)).toBe(false);
    expect(isPlateau({ ...now, weak: 3 }, now, 1)).toBe(false);
  });
});

describe('primary source proof', () => {
  it.each(['stats.example.com', 'census-data.xyz', 'centralbank.example', 'fake.ac'])(
    'is not granted to %s from words or an open suffix',
    (host) => {
      expect(verifiedSourceTypeOf(host)).toBeNull();
    },
  );

  it.each(['www.imf.org', 'census.gov', 'ox.ac.uk', 'mit.edu'])('is granted to %s', (host) => {
    expect(verifiedSourceTypeOf(host)).not.toBeNull();
  });
});
