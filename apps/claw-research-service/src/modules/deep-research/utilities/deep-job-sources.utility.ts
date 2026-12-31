import {
  sharedTokenCount,
  significantTokens,
} from '../../research/utilities/thread-memory.utility';
import { hostLaneKey } from '../../research/utilities/fetch-batch.utility';
import { canonicalUrlKey } from '../../research/utilities/fetch-targets.utility';
import { toDateOrNull } from '../../research/utilities/research-source-rows.utility';
import { decodeEntities } from '../../../common/utilities/html-entities.utility';
import { ResearchSourceType } from '../../../generated/prisma';
import {
  DEEP_JOB_ACADEMIC_SUFFIX,
  DEEP_JOB_HOST_NAME_TYPES,
  DEEP_JOB_HOST_SOURCE_TYPES,
  DEEP_JOB_LABEL_MAX_CHARS,
  DEEP_JOB_OFFICIAL_SUFFIX,
  DEEP_JOB_SITE_MIN_SHARED_TOKENS,
  DEEP_JOB_SITE_QUERY,
  DEEP_JOB_TYPE_PRIORITY,
} from '../constants/deep-discovery.constants';
import {
  DEEP_JOB_RRF_K,
  DEEP_JOB_SEARCH_SNIPPET_MAX_CHARS,
  DEEP_JOB_SNIPPET_MAX_CHARS,
} from '../constants/deep-research.constants';
import { PUBLISHED_AHEAD_MAX_MS } from '../constants/deep-evidence.constants';
import { onePerOrigin } from './deep-job-origin.utility';
import type { PlatformTaggedResult } from '../../platforms/types/platform.types';
import type { DeepJobQueryMeta } from '../types/deep-discovery.types';
import type { DeepJobHit } from '../types/deep-research.types';

const WEB_PROTOCOLS: ReadonlySet<string> = new Set(['http:', 'https:']);

/** Only web addresses become sources: a hit is untrusted input. */
export function isWebUrl(raw: string): boolean {
  return URL.canParse(raw) && WEB_PROTOCOLS.has(new URL(raw).protocol);
}

/**
 * An outlet's own site search returns whatever it has when it has nothing on the subject: a US-Cuba
 * question was "answered" by a local car crash and a coffee shop (2026-12-30). Such a hit must share
 * words with the query. A search of the whole web is ranked by the engine and is left alone.
 */
function isAboutTheQuery(query: string, result: PlatformTaggedResult): boolean {
  const site = DEEP_JOB_SITE_QUERY.exec(query);
  if (site === null) {
    return true;
  }
  const wanted = significantTokens(query.slice(site[0].length));
  const found = significantTokens(`${result.title} ${result.snippet ?? ''}`);
  return sharedTokenCount(wanted, found) >= Math.min(DEEP_JOB_SITE_MIN_SHARED_TOKENS, wanted.size);
}

/**
 * The hit's excerpt and, apart from it, the page text its provider returned. The excerpt stays the short search
 * snippet (some providers send the whole page as their snippet): the page text becomes a source's text only in the
 * checkpoint, after the site's own rules allowed it and `research.useProviderContent` is on.
 */
function excerptOf(result: PlatformTaggedResult): Pick<DeepJobHit, 'snippet' | 'providerText'> {
  const text = decodeEntities(result.pageText ?? '').slice(0, DEEP_JOB_SNIPPET_MAX_CHARS);
  const snippet = decodeEntities(result.snippet ?? '');
  return text === ''
    ? { snippet: snippet.slice(0, DEEP_JOB_SNIPPET_MAX_CHARS) }
    : { snippet: snippet.slice(0, DEEP_JOB_SEARCH_SNIPPET_MAX_CHARS), providerText: text };
}

/** A publication date as a page or engine claims it. One in the future is false, so it is dropped. */
function publishedDateOf(value: string | null): Date | null {
  const date = toDateOrNull(value);
  return date !== null && date.getTime() > Date.now() + PUBLISHED_AHEAD_MAX_MS ? null : date;
}

/** One query's answer as job hits, scored by reciprocal rank (`weight` for the topic itself). */
export function hitsOfQuery(
  query: string,
  results: readonly PlatformTaggedResult[],
  weight: number,
): DeepJobHit[] {
  return results
    .filter((result) => isWebUrl(result.url) && isAboutTheQuery(query, result))
    .map((result, rank) => ({
      url: result.url,
      canonicalKey: canonicalUrlKey(result.url),
      host: hostLaneKey(result.url),
      title: decodeEntities(result.title),
      ...excerptOf(result),
      query,
      score: weight / (DEEP_JOB_RRF_K + rank + 1),
      providerKind: result.providerKind,
      publishedAt: publishedDateOf(result.publishedAt),
    }));
}

/** One row per page: a page several queries or engines found adds up its scores, one engine counted once. */
export function mergeHits(hits: readonly DeepJobHit[]): DeepJobHit[] {
  const byKey = new Map<string, DeepJobHit>();
  for (const hit of onePerOrigin(hits)) {
    const kept = byKey.get(hit.canonicalKey);
    byKey.set(hit.canonicalKey, kept === undefined ? hit : mergedHit(kept, hit));
  }
  return settleHostTypes([...byKey.values()]);
}

/** The hit as its stored columns: the provider text, its mark and the engine of origin are not columns. */
export function sourceColumnsOf(
  hit: DeepJobHit,
): Omit<DeepJobHit, 'providerText' | 'providerRead' | 'origin'> {
  const columns: DeepJobHit = { ...hit };
  delete columns.providerText;
  delete columns.providerRead;
  delete columns.origin;
  return columns;
}

/** The first hit of a page, with the scores added, the fuller provider text and either hit's read mark. */
function mergedHit(kept: DeepJobHit, next: DeepJobHit): DeepJobHit {
  const fuller = (next.providerText?.length ?? 0) > (kept.providerText?.length ?? 0);
  return {
    ...kept,
    score: kept.score + next.score,
    ...(fuller && next.providerText !== undefined ? { providerText: next.providerText } : {}),
    // The mark is about the address, which both hits share.
    ...(next.providerRead === true ? { providerRead: true } : {}),
  };
}

export type PageOfHits = {
  query: string;
  results: readonly PlatformTaggedResult[];
  weight: number;
  /** The engine row that answered (its name, cut to a label). */
  engine: string;
  /** Whose index the row answers from; absent = never merged with another row. */
  origin?: string | undefined;
  /** 1-based result page of that engine. */
  page: number;
  /** Results per page of that engine, so rank carries on across pages. */
  perPage: number;
  meta?: DeepJobQueryMeta | undefined;
};

/**
 * What the address itself proves: the curated host table, or a government, military, university or research suffix.
 * Words in a host name never count, because anyone can register them. Bare `.ac` is an open country code.
 */
export function verifiedSourceTypeOf(host: string): ResearchSourceType | null {
  const bare = host.toLowerCase().replace(/^www\./u, '');
  for (const [suffix, type] of DEEP_JOB_HOST_SOURCE_TYPES) {
    if (bare === suffix || bare.endsWith(`.${suffix}`)) {
      return type;
    }
  }
  if (DEEP_JOB_OFFICIAL_SUFFIX.test(bare)) {
    return ResearchSourceType.OFFICIAL;
  }
  return !bare.endsWith('.ac') && DEEP_JOB_ACADEMIC_SUFFIX.test(bare)
    ? ResearchSourceType.ACADEMIC
    : null;
}

/**
 * The source type of a site, from what is known about it, strongest first: the host table (a known site), the public
 * suffix (government, military, university), what the search kind said (the planner, or a News engine), a word in the
 * host name, else OTHER. The address always beats the search kind, so a statistics office a News engine returned is
 * OFFICIAL, never NEWS.
 */
export function sourceTypeOf(
  host: string,
  planned: ResearchSourceType | null | undefined,
): ResearchSourceType {
  const bare = host.toLowerCase().replace(/^www\./u, '');
  const verified = verifiedSourceTypeOf(host);
  if (verified !== null) {
    return verified;
  }
  if (DEEP_JOB_ACADEMIC_SUFFIX.test(bare)) {
    return ResearchSourceType.ACADEMIC;
  }
  // Only the address can make a site OFFICIAL: a query for "government statements" also returns
  // newspapers, and they were labelled official (USA Today, 2026-12-30).
  if (
    planned !== null &&
    planned !== undefined &&
    planned !== ResearchSourceType.OTHER &&
    planned !== ResearchSourceType.OFFICIAL
  ) {
    return planned;
  }
  for (const [pattern, type] of DEEP_JOB_HOST_NAME_TYPES) {
    if (pattern.test(bare)) {
      return type;
    }
  }
  return ResearchSourceType.OTHER;
}

/**
 * One host, one type: hits of the same host that came back with different types (two queries, two search kinds) all
 * take the most common type, a tie going to the more specific kind. A host the address already decides is untouched.
 */
function settleHostTypes(hits: DeepJobHit[]): DeepJobHit[] {
  const votes = new Map<string, Map<ResearchSourceType, number>>();
  for (const hit of hits) {
    if (hit.sourceType === undefined) {
      continue;
    }
    const tally = votes.get(hit.host) ?? new Map<ResearchSourceType, number>();
    tally.set(hit.sourceType, (tally.get(hit.sourceType) ?? 0) + 1);
    votes.set(hit.host, tally);
  }
  const winner = new Map<string, ResearchSourceType>();
  for (const [host, tally] of votes) {
    if (tally.size < 2) {
      continue;
    }
    const decided = sourceTypeOf(host, null);
    const best = [...tally.entries()].sort(
      (a, b) =>
        b[1] - a[1] || DEEP_JOB_TYPE_PRIORITY.indexOf(a[0]) - DEEP_JOB_TYPE_PRIORITY.indexOf(b[0]),
    )[0];
    winner.set(host, decided === ResearchSourceType.OTHER ? (best?.[0] ?? decided) : decided);
  }
  return hits.map((hit) => {
    const type = winner.get(hit.host);
    return type === undefined ? hit : { ...hit, sourceType: type };
  });
}

/**
 * One result page of one engine as job hits. The score is reciprocal rank over the position across pages, so a
 * result from page 2 scores below page 1 of the same engine, and the page, position, engine and language are kept
 * for the fair selector.
 */
export function hitsOfPage(input: PageOfHits): DeepJobHit[] {
  const offset = (input.page - 1) * input.perPage;
  return input.results
    .filter((result) => isWebUrl(result.url) && isAboutTheQuery(input.query, result))
    .map((result, rank) => {
      const host = hostLaneKey(result.url);
      return {
        url: result.url,
        canonicalKey: canonicalUrlKey(result.url),
        host,
        title: decodeEntities(result.title),
        ...excerptOf(result),
        query: input.query,
        score: input.weight / (DEEP_JOB_RRF_K + offset + rank + 1),
        providerKind: input.engine.slice(0, DEEP_JOB_LABEL_MAX_CHARS),
        publishedAt: publishedDateOf(result.publishedAt),
        rankPage: input.page,
        rankPosition: rank + 1,
        language: input.meta?.language ?? null,
        country: input.meta?.country ?? null,
        sourceType: sourceTypeOf(host, input.meta?.sourceType),
        ...(input.origin === undefined ? {} : { origin: input.origin }),
      };
    });
}
