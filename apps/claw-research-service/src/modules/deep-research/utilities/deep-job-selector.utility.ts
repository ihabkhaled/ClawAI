import { normaliseText } from '../../validation/utilities/research-text.utility';
import { DEEP_PERCENT } from '../constants/deep-discovery.constants';
import type {
  DeepJobCandidate,
  DeepJobSelection,
  DeepJobSelectionRules,
} from '../types/deep-discovery.types';

/** The type and language keys of a candidate that has none. */
const UNKNOWN_TYPE = 'OTHER';
const UNKNOWN_LANGUAGE = 'und';
/** A title shorter than this is too thin to say two pages are copies of one story. */
// invariant(math): below this many characters two equal titles prove nothing ("Home", "News").
const COPY_TITLE_MIN_CHARS = 20;

export const typeKeyOf = (candidate: Pick<DeepJobCandidate, 'sourceType'>): string =>
  candidate.sourceType ?? UNKNOWN_TYPE;
export const languageKeyOf = (candidate: Pick<DeepJobCandidate, 'language'>): string =>
  candidate.language ?? UNKNOWN_LANGUAGE;

/** Best first, and the same order for the same input whatever order the rows came in. */
export function compareCandidates(left: DeepJobCandidate, right: DeepJobCandidate): number {
  return (
    right.score - left.score ||
    (left.rankPage ?? 1) - (right.rankPage ?? 1) ||
    (left.rankPosition ?? 0) - (right.rankPosition ?? 0) ||
    left.canonicalKey.localeCompare(right.canonicalKey)
  );
}

/**
 * A wire story copied by many sites counts once: the title, normalised by the same text rules the evidence
 * validation uses. Pages read later are compared by content hash (`bundle`) and by text (syndication clusters).
 */
export function copyKeyOf(candidate: Pick<DeepJobCandidate, 'title'>): string | null {
  const key = normaliseText(candidate.title ?? '');
  return key.length >= COPY_TITLE_MIN_CHARS ? key : null;
}

type Tally = {
  hosts: Map<string, number>;
  types: Map<string, number>;
  languages: Map<string, number>;
  copies: Set<string>;
  taken: Set<string>;
  total: number;
};

const bump = (map: Map<string, number>, key: string): void => {
  map.set(key, (map.get(key) ?? 0) + 1);
};

const shareCap = (percent: number, base: number): number =>
  percent >= DEEP_PERCENT
    ? Number.POSITIVE_INFINITY
    : Math.max(1, Math.floor((percent * base) / DEEP_PERCENT));

const sum = (map: ReadonlyMap<string, number>): number =>
  [...map.values()].reduce((total, value) => total + value, 0);

/**
 * Picks pages to read from one pool: ranked order, then fair shares. Deterministic: the same candidates and rules
 * always give the same list, so every quota can be tested.
 *
 * 1. Copies of one story count once; a page of a site already at its per-site limit is skipped.
 * 2. A share of the reads goes to sites the job has not read from yet, then a share to results from result page 2
 *    and beyond, before the ranked order fills the rest.
 * 3. No source type and no language takes more than its share while another still has candidates; when only one
 *    is left the shares are relaxed, never the per-site limit.
 * `wanted` pages come first; the next `extra` are the reserve, grouped by source type, that replaces a page that
 * cannot be read.
 */
export function selectPages(
  candidates: readonly DeepJobCandidate[],
  rules: DeepJobSelectionRules,
): DeepJobSelection {
  const pool = [...candidates].filter((candidate) => !candidate.fetchTried).sort(compareCandidates);
  const tally: Tally = {
    hosts: new Map(rules.readHosts),
    types: new Map(rules.readTypes),
    languages: new Map(rules.readLanguages),
    copies: new Set(),
    taken: new Set(),
    total: sum(rules.readTypes),
  };
  for (const candidate of candidates) {
    const key = candidate.fetchTried ? copyKeyOf(candidate) : null;
    if (key !== null) {
      tally.copies.add(key);
    }
  }
  const total = rules.wanted + rules.extra;
  const ordered: DeepJobCandidate[] = [];
  const base = tally.total + total;
  const fits = (candidate: DeepJobCandidate, shares: boolean): boolean => {
    if (tally.taken.has(candidate.id)) {
      return false;
    }
    const copy = copyKeyOf(candidate);
    if (copy !== null && tally.copies.has(copy)) {
      return false;
    }
    if ((tally.hosts.get(candidate.host) ?? 0) >= rules.maxPerSite) {
      return false;
    }
    return (
      !shares ||
      ((tally.types.get(typeKeyOf(candidate)) ?? 0) <
        shareCap(rules.maxSourceTypeSharePercent, base) &&
        (tally.languages.get(languageKeyOf(candidate)) ?? 0) <
          shareCap(rules.maxLanguageSharePercent, base))
    );
  };
  const take = (candidate: DeepJobCandidate): void => {
    tally.taken.add(candidate.id);
    bump(tally.hosts, candidate.host);
    bump(tally.types, typeKeyOf(candidate));
    bump(tally.languages, languageKeyOf(candidate));
    const copy = copyKeyOf(candidate);
    if (copy !== null) {
      tally.copies.add(copy);
    }
    ordered.push(candidate);
  };
  const fill = (limit: number, accepts: (candidate: DeepJobCandidate) => boolean): void => {
    for (const shares of [true, false]) {
      for (const candidate of pool) {
        if (ordered.length >= limit) {
          return;
        }
        if (accepts(candidate) && fits(candidate, shares)) {
          take(candidate);
        }
      }
    }
  };
  const slots = (percent: number): number => Math.floor((percent * total) / DEEP_PERCENT);
  const unseenSite = (candidate: DeepJobCandidate): boolean =>
    (rules.readHosts.get(candidate.host) ?? 0) === 0 && !tally.hosts.has(candidate.host);
  fill(Math.min(total, slots(rules.newSiteSharePercent)), unseenSite);
  fill(
    Math.min(total, ordered.length + slots(rules.deepRankSharePercent)),
    (candidate) => (candidate.rankPage ?? 1) >= 2,
  );
  fill(total, () => true);
  const primary = ordered.slice(0, rules.wanted);
  const reserve = new Map<string, DeepJobCandidate[]>();
  for (const candidate of ordered.slice(rules.wanted)) {
    const list = reserve.get(typeKeyOf(candidate)) ?? [];
    list.push(candidate);
    reserve.set(typeKeyOf(candidate), list);
  }
  return { primary, reserve };
}

/**
 * The next replacement for a page that could not be read: a reserve candidate of the same source type, else the
 * best reserve of any type. Removes it from the reserve; null when the reserve is empty.
 */
export function takeReplacement(
  reserve: Map<string, DeepJobCandidate[]>,
  failed: Pick<DeepJobCandidate, 'sourceType'>,
): DeepJobCandidate | null {
  const same = reserve.get(typeKeyOf(failed));
  const fromSame = same?.shift();
  if (fromSame !== undefined) {
    return fromSame;
  }
  const rest = [...reserve.values()].flat().sort(compareCandidates);
  const next = rest[0];
  if (next === undefined) {
    return null;
  }
  const list = reserve.get(typeKeyOf(next));
  list?.splice(list.indexOf(next), 1);
  return next;
}
