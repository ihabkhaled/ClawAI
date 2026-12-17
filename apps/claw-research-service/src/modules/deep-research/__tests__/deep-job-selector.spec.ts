import { describe, expect, it } from 'vitest';

import { ResearchSourceType } from '../../../generated/prisma';
import {
  compareCandidates,
  selectPages,
  takeReplacement,
} from '../utilities/deep-job-selector.utility';
import type { DeepJobCandidate, DeepJobSelectionRules } from '../types/deep-discovery.types';

let counter = 0;
const candidate = (overrides: Partial<DeepJobCandidate> = {}): DeepJobCandidate => {
  counter += 1;
  return {
    id: `c${String(counter)}`,
    url: `https://site${String(counter)}.example/a`,
    canonicalKey: `site${String(counter)}.example/a`,
    host: `site${String(counter)}.example`,
    title: `A title number ${String(counter)} nobody else has`,
    score: 1 / counter,
    fetchTried: false,
    rankPage: 1,
    rankPosition: counter,
    language: 'en',
    sourceType: ResearchSourceType.NEWS,
    ...overrides,
  };
};

const rules = (overrides: Partial<DeepJobSelectionRules> = {}): DeepJobSelectionRules => ({
  wanted: 8,
  extra: 0,
  maxPerSite: 5,
  maxSourceTypeSharePercent: 100,
  maxLanguageSharePercent: 100,
  deepRankSharePercent: 0,
  newSiteSharePercent: 0,
  readHosts: new Map(),
  readTypes: new Map(),
  readLanguages: new Map(),
  ...overrides,
});

const idsOf = (list: readonly DeepJobCandidate[]): string[] => list.map((item) => item.id);

describe('the fair selector', () => {
  it('gives the same list for the same input whatever order it arrives in', () => {
    const pool = Array.from({ length: 40 }, (_, index) =>
      candidate({ score: (index % 7) / 10, rankPage: (index % 3) + 1 }),
    );
    const all = rules({
      deepRankSharePercent: 25,
      newSiteSharePercent: 15,
      maxSourceTypeSharePercent: 60,
    });
    const first = selectPages(pool, all);
    const reversed = selectPages([...pool].reverse(), all);
    const shuffled = selectPages(
      [...pool].sort(
        (a, b) => a.canonicalKey.length - b.canonicalKey.length || b.id.localeCompare(a.id),
      ),
      all,
    );
    expect(idsOf(reversed.primary)).toEqual(idsOf(first.primary));
    expect(idsOf(shuffled.primary)).toEqual(idsOf(first.primary));
  });

  it('breaks a tie by rank, then position, then address', () => {
    const a = candidate({ score: 1, rankPage: 1, rankPosition: 2, canonicalKey: 'b' });
    const b = candidate({ score: 1, rankPage: 1, rankPosition: 1, canonicalKey: 'z' });
    const c = candidate({ score: 1, rankPage: 2, rankPosition: 1, canonicalKey: 'a' });
    expect([c, a, b].sort(compareCandidates).map((item) => item.id)).toEqual([b.id, a.id, c.id]);
  });

  it('never reads more than the per-site limit from one site, counting earlier slices', () => {
    const rich = Array.from({ length: 10 }, () => candidate({ host: 'rich.example' }));
    const others = Array.from({ length: 6 }, () => candidate());
    const picked = selectPages([...rich, ...others], rules({ maxPerSite: 3 })).primary;
    expect(picked.filter((item) => item.host === 'rich.example')).toHaveLength(3);
    const later = selectPages(
      [...rich, ...others],
      rules({ maxPerSite: 3, readHosts: new Map([['rich.example', 2]]) }),
    ).primary;
    expect(later.filter((item) => item.host === 'rich.example')).toHaveLength(1);
  });

  it('keeps one source type under its share while others still have candidates', () => {
    const news = Array.from({ length: 12 }, (_, index) => candidate({ score: 10 - index / 10 }));
    const forum = Array.from({ length: 6 }, () =>
      candidate({ score: 0.01, sourceType: ResearchSourceType.FORUM }),
    );
    const picked = selectPages(
      [...news, ...forum],
      rules({ wanted: 8, maxSourceTypeSharePercent: 50 }),
    ).primary;
    expect(picked.filter((item) => item.sourceType === ResearchSourceType.NEWS)).toHaveLength(4);
    expect(picked.filter((item) => item.sourceType === ResearchSourceType.FORUM)).toHaveLength(4);
  });

  it('relaxes the shares, never the site limit, when only one type is left', () => {
    const news = Array.from({ length: 12 }, () => candidate());
    const picked = selectPages(news, rules({ wanted: 8, maxSourceTypeSharePercent: 25 })).primary;
    expect(picked).toHaveLength(8);
  });

  it('keeps one language under its share while another has candidates', () => {
    const english = Array.from({ length: 12 }, (_, index) => candidate({ score: 5 - index / 10 }));
    const arabic = Array.from({ length: 6 }, () => candidate({ score: 0.01, language: 'ar' }));
    const picked = selectPages(
      [...english, ...arabic],
      rules({ wanted: 10, maxLanguageSharePercent: 60 }),
    ).primary;
    expect(picked.filter((item) => item.language === 'en')).toHaveLength(6);
    expect(picked.filter((item) => item.language === 'ar')).toHaveLength(4);
  });

  it('reserves a share of the reads for result page 2 and beyond', () => {
    const top = Array.from({ length: 12 }, (_, index) => candidate({ score: 9 - index / 10 }));
    const deep = Array.from({ length: 6 }, () => candidate({ score: 0.001, rankPage: 2 }));
    const without = selectPages([...top, ...deep], rules({ wanted: 8 })).primary;
    const withShare = selectPages(
      [...top, ...deep],
      rules({ wanted: 8, deepRankSharePercent: 25 }),
    ).primary;
    expect(without.filter((item) => (item.rankPage ?? 1) >= 2)).toHaveLength(0);
    expect(withShare.filter((item) => (item.rankPage ?? 1) >= 2)).toHaveLength(2);
  });

  it('reserves a share of the reads for sites the job has never read from', () => {
    const known = Array.from({ length: 10 }, (_, index) =>
      candidate({ host: `known${String(index)}.example`, score: 9 - index / 10 }),
    );
    const fresh = Array.from({ length: 4 }, () => candidate({ score: 0.001 }));
    const readHosts = new Map(known.map((item) => [item.host, 1]));
    const picked = selectPages(
      [...known, ...fresh],
      rules({ wanted: 8, newSiteSharePercent: 25, readHosts }),
    ).primary;
    expect(picked.filter((item) => !readHosts.has(item.host))).toHaveLength(2);
  });

  it('counts copies of one wire story once', () => {
    const wire = 'Parliament passes the energy security bill after a long debate';
    const copies = Array.from({ length: 6 }, () => candidate({ title: wire, score: 5 }));
    const others = Array.from({ length: 4 }, () => candidate());
    const picked = selectPages([...copies, ...others], rules({ wanted: 8 })).primary;
    expect(picked.filter((item) => item.title === wire)).toHaveLength(1);
    expect(picked).toHaveLength(5);
  });

  it('does not treat two short generic titles as copies', () => {
    const picked = selectPages(
      [candidate({ title: 'Home' }), candidate({ title: 'Home' })],
      rules(),
    ).primary;
    expect(picked).toHaveLength(2);
  });

  it('never picks a page already tried, and treats a tried copy as read', () => {
    const wire = 'Parliament passes the energy security bill after a long debate';
    const tried = candidate({ fetchTried: true, title: wire });
    const twin = candidate({ title: wire });
    const fresh = candidate();
    expect(idsOf(selectPages([tried, twin, fresh], rules()).primary)).toEqual([fresh.id]);
  });

  it('holds back the extra candidates by type as replacements', () => {
    const news = Array.from({ length: 6 }, (_, index) => candidate({ score: 5 - index / 10 }));
    const forum = Array.from({ length: 4 }, (_, index) =>
      candidate({ score: 2 - index / 10, sourceType: ResearchSourceType.FORUM }),
    );
    const selection = selectPages([...news, ...forum], rules({ wanted: 4, extra: 3 }));
    expect(selection.primary).toHaveLength(4);
    const reserved = [...selection.reserve.values()].flat();
    expect(reserved).toHaveLength(3);
    expect(new Set([...idsOf(selection.primary), ...idsOf(reserved)]).size).toBe(7);
  });

  it('replaces a failed page with the next candidate of the same type, else the best left', () => {
    const forum = candidate({ sourceType: ResearchSourceType.FORUM });
    const news = candidate({ score: 3 });
    const reserve = new Map([
      [ResearchSourceType.FORUM as string, [forum]],
      [ResearchSourceType.NEWS as string, [news]],
    ]);
    expect(takeReplacement(reserve, { sourceType: ResearchSourceType.FORUM })?.id).toBe(forum.id);
    expect(takeReplacement(reserve, { sourceType: ResearchSourceType.FORUM })?.id).toBe(news.id);
    expect(takeReplacement(reserve, { sourceType: ResearchSourceType.FORUM })).toBeNull();
  });
});
