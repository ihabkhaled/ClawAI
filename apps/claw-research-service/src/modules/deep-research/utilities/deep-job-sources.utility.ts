import { contentHashOf } from '../../../common/utilities/content-hash.utility';
import { hostLaneKey } from '../../research/utilities/fetch-batch.utility';
import { canonicalUrlKey } from '../../research/utilities/fetch-targets.utility';
import { toDateOrNull } from '../../research/utilities/research-source-rows.utility';
import {
  DEEP_JOB_MAX_PAGES_PER_HOST,
  DEEP_JOB_RRF_K,
  DEEP_JOB_SNIPPET_MAX_CHARS,
} from '../constants/deep-research.constants';
import type { FetchResult } from '../../fetch/types/fetch.types';
import type { PlatformTaggedResult } from '../../platforms/types/platform.types';
import type { DeepJobHit, DeepJobReadPage, DeepJobSourceBrief } from '../types/deep-research.types';

const WEB_PROTOCOLS: ReadonlySet<string> = new Set(['http:', 'https:']);

/** Only web addresses become sources: a hit is untrusted input. */
export function isWebUrl(raw: string): boolean {
  return URL.canParse(raw) && WEB_PROTOCOLS.has(new URL(raw).protocol);
}

/** One query's answer as job hits, scored by reciprocal rank (`weight` for the topic itself). */
export function hitsOfQuery(
  query: string,
  results: readonly PlatformTaggedResult[],
  weight: number,
): DeepJobHit[] {
  return results
    .filter((result) => isWebUrl(result.url))
    .map((result, rank) => ({
      url: result.url,
      canonicalKey: canonicalUrlKey(result.url),
      host: hostLaneKey(result.url),
      title: result.title,
      snippet: (result.snippet ?? '').slice(0, DEEP_JOB_SNIPPET_MAX_CHARS),
      query,
      score: weight / (DEEP_JOB_RRF_K + rank + 1),
      providerKind: result.providerKind,
      publishedAt: toDateOrNull(result.publishedAt),
    }));
}

/** One row per page: a page several queries found adds up its scores. */
export function mergeHits(hits: readonly DeepJobHit[]): DeepJobHit[] {
  const byKey = new Map<string, DeepJobHit>();
  for (const hit of hits) {
    const kept = byKey.get(hit.canonicalKey);
    byKey.set(
      hit.canonicalKey,
      kept === undefined ? hit : { ...kept, score: kept.score + hit.score },
    );
  }
  return [...byKey.values()];
}

/** The best pages never opened, at most `DEEP_JOB_MAX_PAGES_PER_HOST` per site over the whole job. */
export function pickPages(
  sources: readonly DeepJobSourceBrief[],
  limit: number,
): DeepJobSourceBrief[] {
  const perHost = new Map<string, number>();
  for (const source of sources) {
    if (source.fetchTried) {
      perHost.set(source.host, (perHost.get(source.host) ?? 0) + 1);
    }
  }
  const picked: DeepJobSourceBrief[] = [];
  for (const source of [...sources].sort((a, b) => b.score - a.score)) {
    const opened = perHost.get(source.host) ?? 0;
    if (picked.length < limit && !source.fetchTried && opened < DEEP_JOB_MAX_PAGES_PER_HOST) {
      picked.push(source);
      perHost.set(source.host, opened + 1);
    }
  }
  return picked;
}

/** A fetched page as the job stores it; null when only a shell came back (it was not read). */
export function readPageOf(
  source: DeepJobSourceBrief,
  result: FetchResult,
): DeepJobReadPage | null {
  const text = result.content.slice(0, DEEP_JOB_SNIPPET_MAX_CHARS);
  if (result.thinContent === true || text.trim().length === 0) {
    return null;
  }
  return {
    id: source.id,
    title: result.title ?? source.title,
    snippet: text,
    contentHash: contentHashOf(result.content),
  };
}
