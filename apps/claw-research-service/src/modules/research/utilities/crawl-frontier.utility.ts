import {
  FRONTIER_BUDGET_SHARE,
  FRONTIER_HIT_BASE_PRIORITY,
  FRONTIER_LINK_CONFIDENCE,
  FRONTIER_MAX_LINKS_PER_PAGE,
  FRONTIER_MIN_DEPTH,
  FRONTIER_MIN_TOPIC_MATCHES,
  FRONTIER_REFUSED_EXTENSION_PATTERN,
  FRONTIER_REFUSED_PATH_PATTERN,
  FRONTIER_REFUSED_QUERY_PATTERN,
} from '../../../common/constants/media-research.constants';
import { FRONTIER_CLASS_WEIGHTS } from '../../../common/constants/frontier-weight.constants';
import { HTML_MAX_URL_CHARS } from '../../../common/constants/html-extract.constants';
import { sha1Short } from '../../../common/utilities/hash.utility';
import type { EvidenceItem } from '../types/evidence-bundle.types';
import { sourceClassOf } from '../../validation/utilities/source-score.utility';
import { topicTokensOf } from '../../validation/utilities/research-text.utility';
import { hostLaneKey } from './fetch-batch.utility';
import { canonicalUrlKey } from './fetch-targets.utility';
import { isPublicLookingHost } from './public-looking-host.utility';
import { sharedTokenCount } from './thread-memory.utility';
import type {
  FrontierCandidate,
  PageLinks,
  PickFrontierInput,
} from '../types/media-frontier.types';

/** The evidence item a linked page starts as: unread until `FetchService` reads it. */
export function frontierHitOf(candidate: FrontierCandidate): EvidenceItem {
  return {
    id: sha1Short(`frontier:${candidate.url}`),
    title: null,
    url: candidate.url,
    snippet: '',
    source: 'search',
    providerKind: null,
    publishedAt: null,
    fetchedAt: null,
    confidence: FRONTIER_LINK_CONFIDENCE,
  };
}

/** Pages of the depth budget the frontier reads; 0 below depth 3 or outside engine runs. */
export function frontierShareOf(engine: boolean, depth: number | null, fetchTopN: number): number {
  return engine && depth !== null && depth >= FRONTIER_MIN_DEPTH
    ? Math.floor(fetchTopN * FRONTIER_BUDGET_SHARE)
    : 0;
}

/**
 * How worth reading a link is, from its address alone; null = never follow it.
 * It must share a topic word with the question; the publisher class adds weight,
 * and social, video, shop and forum links are not followed. Links that do
 * something on GET (sign out, unsubscribe, token or session parameters), files
 * and non-http addresses are refused. The fetch still passes robots.txt, the
 * domain policy and the SSRF guards in `FetchService`.
 */
export function linkPriority(raw: string, topic: ReadonlySet<string>): number | null {
  const url = parseLink(raw);
  if (url === null) {
    return null;
  }
  const weight = FRONTIER_CLASS_WEIGHTS.get(sourceClassOf({ url: raw }));
  const matches = sharedTokenCount(topic, topicTokensOf(readablePath(url)));
  return weight === undefined || matches < FRONTIER_MIN_TOPIC_MATCHES ? null : matches + weight;
}

function parseLink(raw: string): URL | null {
  if (raw.length > HTML_MAX_URL_CHARS) {
    return null;
  }
  try {
    const url = new URL(raw);
    const path = url.pathname.toLowerCase();
    const refused =
      (url.protocol !== 'https:' && url.protocol !== 'http:') ||
      url.username !== '' ||
      url.password !== '' ||
      !isPublicLookingHost(url.hostname) ||
      FRONTIER_REFUSED_PATH_PATTERN.test(path) ||
      FRONTIER_REFUSED_EXTENSION_PATTERN.test(path) ||
      FRONTIER_REFUSED_QUERY_PATTERN.test(url.search.slice(1));
    return refused ? null : url;
  } catch {
    return null;
  }
}

function readablePath(url: URL): string {
  let path = url.pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    // A badly encoded path is read as written.
  }
  return path.replaceAll(/[/_+.-]+/gu, ' ');
}

/** Links found on read pages that point to ANOTHER site, best priority per address. */
function linkCandidates(
  pageLinks: readonly PageLinks[],
  topic: ReadonlySet<string>,
): FrontierCandidate[] {
  return pageLinks.flatMap(({ from, links }) => {
    const fromHost = hostLaneKey(from);
    return links.slice(0, FRONTIER_MAX_LINKS_PER_PAGE).flatMap((url): FrontierCandidate[] => {
      const priority = hostLaneKey(url) === fromHost ? null : linkPriority(url, topic);
      // The parsed spelling, never the page's own: an `href` may hold line breaks and spaces.
      return priority === null
        ? []
        : [{ url: new URL(url).href, priority, hit: null, parentUrl: from }];
    });
  });
}

/**
 * The cross-site frontier (plan B6): unread search hits and on-topic links to
 * other sites, best first, one page per site, never a page already read, pasted
 * or excluded.
 */
export function pickFrontier(input: PickFrontierInput): FrontierCandidate[] {
  const hits = input.hits.map((hit): FrontierCandidate => ({
    url: hit.url,
    priority:
      FRONTIER_HIT_BASE_PRIORITY +
      hit.confidence +
      (FRONTIER_CLASS_WEIGHTS.get(sourceClassOf(hit)) ?? 0),
    hit,
    parentUrl: null,
  }));
  const ranked = [...hits, ...linkCandidates(input.pageLinks, input.topic)].sort(
    (left, right) => right.priority - left.priority,
  );
  const seen = new Set(input.seenUrls.map((url) => canonicalUrlKey(url)));
  const hosts = new Set<string>();
  const picked: FrontierCandidate[] = [];
  for (const candidate of ranked) {
    const key = canonicalUrlKey(candidate.url);
    const host = hostLaneKey(candidate.url);
    if (picked.length >= input.limit || seen.has(key) || hosts.has(host)) {
      continue;
    }
    seen.add(key);
    hosts.add(host);
    picked.push(candidate);
  }
  return picked;
}
