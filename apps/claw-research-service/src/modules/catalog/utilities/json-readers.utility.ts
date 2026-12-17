import { CATALOG_JSON_LD_WALK_BUDGET } from '../constants/catalog.constants';
import { JSON_LD_ARTICLE_TYPES } from '../constants/catalog-reader.constants';
import { buildItem, uniqueItems } from './catalog-item.utility';
import { completeObjectsOfArray, parseJsonOrNull } from './partial-json.utility';
import type { CatalogFeedItem } from '../types/catalog.types';

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function renderedOf(value: unknown): unknown {
  return asRecord(value)?.['rendered'] ?? value;
}

/** WordPress REST `posts` (a whole body, or one cut at the fetch limit): link, title, date, excerpt. */
export function wordpressItems(body: string, base: string, max: number): CatalogFeedItem[] {
  const whole = parseJsonOrNull(body);
  const rows = Array.isArray(whole) ? (whole as unknown[]) : partialRows(body, max);
  return uniqueItems(
    rows.map((row) => {
      const post = asRecord(row);
      return post === undefined
        ? null
        : buildItem({
            url: post['link'],
            base,
            title: renderedOf(post['title']),
            date: post['date_gmt'] ?? post['date'],
            summary: renderedOf(post['excerpt']),
          });
    }),
    max,
  );
}

function partialRows(body: string, max: number): unknown[] {
  const start = body.indexOf('[');
  return start === -1 ? [] : completeObjectsOfArray(`{"rows":${body.slice(start)}`, 'rows', max);
}

/** Discourse `latest.json`: `topic_list.topics[]` to `<origin>/t/<slug>/<id>`; works on a body cut at the fetch limit. */
export function discourseItems(body: string, origin: string, max: number): CatalogFeedItem[] {
  const whole = asRecord(parseJsonOrNull(body));
  const wholeTopics = asRecord(whole?.['topic_list'])?.['topics'];
  const topics = Array.isArray(wholeTopics)
    ? (wholeTopics as unknown[])
    : completeObjectsOfArray(body, 'topics', max);
  return uniqueItems(
    topics.map((raw) => {
      const topic = asRecord(raw);
      const slug = topic?.['slug'];
      const id = topic?.['id'];
      if (typeof slug !== 'string' || typeof id !== 'number' || !Number.isSafeInteger(id)) {
        return null;
      }
      return buildItem({
        url: `/t/${encodeURIComponent(slug)}/${String(id)}`,
        base: origin,
        title: topic?.['title'],
        date: topic?.['last_posted_at'] ?? topic?.['created_at'],
      });
    }),
    max,
  );
}

function typesOf(node: Record<string, unknown>): string[] {
  const type = node['@type'];
  const list = Array.isArray(type) ? type : [type];
  return list
    .filter((entry): entry is string => typeof entry === 'string')
    .map((t) => t.toLowerCase());
}

function collectArticles(
  node: unknown,
  into: Record<string, unknown>[],
  budget: { left: number },
): void {
  budget.left -= 1;
  if (budget.left <= 0) {
    return;
  }
  if (Array.isArray(node)) {
    for (const child of node) collectArticles(child, into, budget);
    return;
  }
  const record = asRecord(node);
  if (record === undefined) {
    return;
  }
  if (typesOf(record).some((type) => JSON_LD_ARTICLE_TYPES.has(type))) {
    into.push(record);
  }
  collectArticles(record['@graph'], into, budget);
  collectArticles(record['itemListElement'], into, budget);
  collectArticles(record['item'], into, budget);
  collectArticles(record['hasPart'], into, budget);
}

/**
 * Articles named by JSON-LD blocks already parsed from a page (`FetchResult.metadata.jsonLd`): an Article, a
 * NewsArticle or a BlogPosting, alone, in an `@graph` or in an `ItemList`. A bounded walk, never recursion over
 * the whole object; a value that is not text is ignored.
 */
export function jsonLdItems(
  blocks: readonly unknown[],
  base: string,
  max: number,
): CatalogFeedItem[] {
  const found: Record<string, unknown>[] = [];
  const budget = { left: CATALOG_JSON_LD_WALK_BUDGET };
  collectArticles(blocks, found, budget);
  return uniqueItems(
    found.map((article) =>
      buildItem({
        url:
          article['url'] ??
          asRecord(article['mainEntityOfPage'])?.['@id'] ??
          article['mainEntityOfPage'],
        base,
        title: article['headline'] ?? article['name'],
        date: article['datePublished'] ?? article['dateModified'],
        summary: article['description'],
      }),
    ),
    max,
  );
}

/** Mastodon-compatible `timelines/public`: status page links and their text. */
export function activityPubItems(body: string, base: string, max: number): CatalogFeedItem[] {
  const whole = parseJsonOrNull(body);
  const rows = Array.isArray(whole) ? (whole as unknown[]) : partialRows(body, max);
  return uniqueItems(
    rows.map((row) => {
      const status = asRecord(row);
      return status === undefined
        ? null
        : buildItem({
            url: status['url'],
            base,
            summary: status['content'],
            date: status['created_at'],
          });
    }),
    max,
  );
}

/** Bluesky `getAuthorFeed`: each post as its public `bsky.app` page. */
export function atprotoItems(body: string, max: number): CatalogFeedItem[] {
  const feed = asRecord(parseJsonOrNull(body))?.['feed'];
  const rows = Array.isArray(feed) ? (feed as unknown[]) : [];
  return uniqueItems(
    rows.map((row) => {
      const post = asRecord(asRecord(row)?.['post']);
      const uri = post?.['uri'];
      const handle = asRecord(post?.['author'])?.['handle'];
      const key = typeof uri === 'string' ? uri.split('/').at(-1) : undefined;
      if (typeof handle !== 'string' || key === undefined || !/^[a-z0-9]{6,32}$/u.test(key)) {
        return null;
      }
      const record = asRecord(post?.['record']);
      return buildItem({
        url: `https://bsky.app/profile/${encodeURIComponent(handle)}/post/${key}`,
        base: 'https://bsky.app',
        summary: record?.['text'],
        date: record?.['createdAt'],
      });
    }),
    max,
  );
}

/** nodeinfo discovery document: the schema address to read next, or null. */
export function nodeinfoSchemaUrl(body: string, prefix: string): string | null {
  const links = asRecord(parseJsonOrNull(body))?.['links'];
  for (const link of Array.isArray(links) ? (links as unknown[]) : []) {
    const entry = asRecord(link);
    const rel = entry?.['rel'];
    const href = entry?.['href'];
    if (typeof rel === 'string' && rel.startsWith(prefix) && typeof href === 'string') {
      return href;
    }
  }
  return null;
}

/** Software name from a nodeinfo schema document, lower case, or null. */
export function nodeinfoSoftware(body: string): string | null {
  const name = asRecord(asRecord(parseJsonOrNull(body))?.['software'])?.['name'];
  return typeof name === 'string' ? name.toLowerCase() : null;
}
