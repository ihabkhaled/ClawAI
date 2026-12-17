import { hostLaneKey } from '../../research/utilities/fetch-batch.utility';
import { canonicalUrlKey } from '../../research/utilities/fetch-targets.utility';
import { toDateOrNull } from '../../research/utilities/research-source-rows.utility';
import { ResearchSourceType } from '../../../generated/prisma';
import {
  DEEP_JOB_HOST_SOURCE_TYPES,
  DEEP_JOB_LABEL_MAX_CHARS,
} from '../constants/deep-discovery.constants';
import { DEEP_JOB_RRF_K, DEEP_JOB_SNIPPET_MAX_CHARS } from '../constants/deep-research.constants';
import type { PlatformTaggedResult } from '../../platforms/types/platform.types';
import type { DeepJobQueryMeta } from '../types/deep-discovery.types';
import type { DeepJobHit } from '../types/deep-research.types';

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

export type PageOfHits = {
  query: string;
  results: readonly PlatformTaggedResult[];
  weight: number;
  /** The engine row that answered (its name, cut to a label). */
  engine: string;
  /** 1-based result page of that engine. */
  page: number;
  /** Results per page of that engine, so rank carries on across pages. */
  perPage: number;
  meta?: DeepJobQueryMeta | undefined;
};

/** The source type of a site: a known host decides, else what the planner said the query was for, else OTHER. */
export function sourceTypeOf(
  host: string,
  planned: ResearchSourceType | null | undefined,
): ResearchSourceType {
  const bare = host.toLowerCase().replace(/^www\./u, '');
  for (const [suffix, type] of DEEP_JOB_HOST_SOURCE_TYPES) {
    if (bare === suffix || bare.endsWith(`.${suffix}`)) {
      return type;
    }
  }
  return planned ?? ResearchSourceType.OTHER;
}

/**
 * One result page of one engine as job hits. The score is reciprocal rank over the position across pages, so a
 * result from page 2 scores below page 1 of the same engine, and the page, position, engine and language are kept
 * for the fair selector.
 */
export function hitsOfPage(input: PageOfHits): DeepJobHit[] {
  const offset = (input.page - 1) * input.perPage;
  return input.results
    .filter((result) => isWebUrl(result.url))
    .map((result, rank) => {
      const host = hostLaneKey(result.url);
      return {
        url: result.url,
        canonicalKey: canonicalUrlKey(result.url),
        host,
        title: result.title,
        snippet: (result.snippet ?? '').slice(0, DEEP_JOB_SNIPPET_MAX_CHARS),
        query: input.query,
        score: input.weight / (DEEP_JOB_RRF_K + offset + rank + 1),
        providerKind: input.engine.slice(0, DEEP_JOB_LABEL_MAX_CHARS),
        publishedAt: toDateOrNull(result.publishedAt),
        rankPage: input.page,
        rankPosition: rank + 1,
        language: input.meta?.language ?? null,
        country: input.meta?.country ?? null,
        sourceType: sourceTypeOf(host, input.meta?.sourceType),
      };
    });
}
