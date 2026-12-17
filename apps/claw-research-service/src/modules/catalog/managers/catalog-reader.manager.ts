import { Injectable } from '@nestjs/common';

import { ResearchReadRoute } from '../../../generated/prisma';
import {
  ACTIVITYPUB_NODEINFO_REL_PREFIX,
  ACTIVITYPUB_SOFTWARE_NAMES,
  NO_PAGE_SIGNALS,
} from '../constants/catalog-reader.constants';
import {
  CATALOG_ATPROTO_FEED_PATH,
  CATALOG_ATPROTO_HOST,
  CATALOG_DISCOURSE_LATEST_PATH,
  CATALOG_FEED_GUESS_PATHS,
  CATALOG_MASTODON_TIMELINE_PATH,
  CATALOG_MAX_SITEMAP_DEPTH,
  CATALOG_NEWS_SITEMAP_PATHS,
  CATALOG_NODEINFO_PATH,
  CATALOG_WORDPRESS_POSTS_PATH,
  CATALOG_XML_MAX_DEPTH,
} from '../constants/catalog.constants';
import { CatalogProtocol } from '../enums/catalog-protocol.enum';
import { feedItemsFromXml } from '../utilities/feed-items.utility';
import {
  activityPubItems,
  atprotoItems,
  discourseItems,
  jsonLdItems,
  nodeinfoSchemaUrl,
  nodeinfoSoftware,
  wordpressItems,
} from '../utilities/json-readers.utility';
import { oembedItems } from '../utilities/oembed-items.utility';
import { isOnSourceSite } from '../utilities/same-site.utility';
import { readNewsSitemap } from '../utilities/news-sitemap.utility';
import { readPageSignals } from '../utilities/page-signals.utility';
import { isXmlSafeToRead } from '../utilities/xml-safety.utility';
import type {
  CatalogFetched,
  CatalogFetcher,
  CatalogPageSignals,
  CatalogReaderRun,
  CatalogReadLimits,
  CatalogReadSession,
  CatalogReadTarget,
} from '../types/catalog-reader.types';
import type { CatalogFeedItem, CatalogReadResult } from '../types/catalog.types';

/**
 * Reads one catalogue source with the cheapest protocol that works: its saved feed, the feeds its home page
 * advertises, WordPress REST, Discourse, a news sitemap, guessed feed paths, JSON-LD articles on the home page, then
 * ActivityPub and AT Protocol. Every request goes through the injected fetcher (the product's own fetch chain: robots,
 * SSRF, size cap, domain policy), at most `maxAttempts` of them; every body is hostile text and is bounded before a
 * parser sees it. The first protocol that yields a link wins.
 */
@Injectable()
export class CatalogReaderManager {
  async read(
    target: CatalogReadTarget,
    fetcher: CatalogFetcher,
    limits: CatalogReadLimits,
  ): Promise<CatalogReaderRun> {
    const session: CatalogReadSession = { fetcher, limits, attempts: [] };
    const origin = new URL(target.homeUrl).origin;
    const stored = target.feedUrl === null ? null : await this.tryFeed(session, target.feedUrl);
    if (stored !== null) {
      return { result: stored, attempts: session.attempts, oembedUrl: null };
    }
    const home = await this.load(session, target.homeUrl, CatalogProtocol.RSS);
    const signals = home === null ? NO_PAGE_SIGNALS : readPageSignals(home.body, home.finalUrl);
    const result =
      (await this.fromAdvertisedFeeds(session, home)) ??
      (await this.fromApis(session, target, origin, signals)) ??
      (await this.fromSitemaps(session, origin)) ??
      (await this.fromGuessedFeeds(session, origin)) ??
      this.fromJsonLd(home, target.homeUrl, limits) ??
      (await this.fromOembed(session, target.domain, signals.oembedUrl, home?.finalUrl ?? null)) ??
      (await this.fromFediverse(session, target, origin));
    return { result, attempts: session.attempts, oembedUrl: signals.oembedUrl };
  }

  private async load(
    session: CatalogReadSession,
    url: string,
    protocol: CatalogProtocol,
  ): Promise<CatalogFetched | null> {
    if (session.attempts.length >= session.limits.maxAttempts) {
      return null;
    }
    const fetched = await session.fetcher(url);
    const tooBig = fetched !== null && fetched.body.length > session.limits.maxChars;
    session.attempts.push({
      protocol,
      url,
      ok: fetched !== null && !tooBig,
      reason: this.attemptReason(fetched, tooBig),
    });
    return tooBig ? null : fetched;
  }

  private attemptReason(fetched: CatalogFetched | null, tooBig: boolean): string | null {
    if (fetched === null) {
      return 'not readable';
    }
    return tooBig ? 'body over the size limit' : null;
  }

  private markEmpty(session: CatalogReadSession, reason: string): void {
    const last = session.attempts.at(-1);
    if (last !== undefined) {
      last.ok = false;
      last.reason = reason;
    }
  }

  private done(
    protocol: CatalogProtocol,
    route: ResearchReadRoute,
    feedUrl: string,
    items: CatalogFeedItem[],
  ): CatalogReadResult | null {
    return items.length === 0 ? null : { protocol, route, feedUrl, items };
  }

  private async tryFeed(
    session: CatalogReadSession,
    url: string,
  ): Promise<CatalogReadResult | null> {
    const fetched = await this.load(session, url, CatalogProtocol.RSS);
    if (fetched === null) {
      return null;
    }
    const safe = isXmlSafeToRead(fetched.body, session.limits.maxChars, CATALOG_XML_MAX_DEPTH);
    const parsed = safe
      ? feedItemsFromXml(fetched.body, fetched.finalUrl, session.limits.maxItems)
      : null;
    const protocol = parsed?.kind === 'atom' ? CatalogProtocol.ATOM : CatalogProtocol.RSS;
    const result =
      parsed === null
        ? null
        : this.done(protocol, ResearchReadRoute.FEED, fetched.finalUrl, parsed.items);
    if (result === null) {
      this.markEmpty(session, safe ? 'no feed items' : 'XML refused');
    }
    return result;
  }

  private async fromAdvertisedFeeds(
    session: CatalogReadSession,
    home: CatalogFetched | null,
  ): Promise<CatalogReadResult | null> {
    for (const url of (home?.feedUrls ?? []).slice(0, 2)) {
      const found = await this.tryFeed(session, new URL(url, home?.finalUrl).href);
      if (found !== null) {
        return found;
      }
    }
    return null;
  }

  private async fromApis(
    session: CatalogReadSession,
    target: CatalogReadTarget,
    origin: string,
    signals: CatalogPageSignals,
  ): Promise<CatalogReadResult | null> {
    if (signals.wordpress) {
      const url = `${origin}${CATALOG_WORDPRESS_POSTS_PATH}`;
      const fetched = await this.load(session, url, CatalogProtocol.WORDPRESS);
      const items =
        fetched === null ? [] : wordpressItems(fetched.body, origin, session.limits.maxItems);
      const found = this.done(CatalogProtocol.WORDPRESS, ResearchReadRoute.API, url, items);
      if (found !== null || fetched === null) {
        return found;
      }
      this.markEmpty(session, 'no posts');
    }
    return signals.discourse || target.isForum ? this.fromDiscourse(session, origin) : null;
  }

  private async fromDiscourse(
    session: CatalogReadSession,
    origin: string,
  ): Promise<CatalogReadResult | null> {
    const url = `${origin}${CATALOG_DISCOURSE_LATEST_PATH}`;
    const fetched = await this.load(session, url, CatalogProtocol.DISCOURSE);
    const items =
      fetched === null ? [] : discourseItems(fetched.body, origin, session.limits.maxItems);
    const found = this.done(CatalogProtocol.DISCOURSE, ResearchReadRoute.API, url, items);
    if (found === null && fetched !== null) {
      this.markEmpty(session, 'no topics');
    }
    return found;
  }

  private async fromSitemaps(
    session: CatalogReadSession,
    origin: string,
  ): Promise<CatalogReadResult | null> {
    for (const path of CATALOG_NEWS_SITEMAP_PATHS) {
      const found = await this.readSitemap(session, `${origin}${path}`, 0);
      if (found !== null) {
        return found;
      }
      if (session.attempts.length >= session.limits.maxAttempts) {
        return null;
      }
    }
    return null;
  }

  private async readSitemap(
    session: CatalogReadSession,
    url: string,
    depth: number,
  ): Promise<CatalogReadResult | null> {
    const fetched = await this.load(session, url, CatalogProtocol.NEWS_SITEMAP);
    if (fetched === null) {
      return null;
    }
    if (!isXmlSafeToRead(fetched.body, session.limits.maxChars, CATALOG_XML_MAX_DEPTH)) {
      this.markEmpty(session, 'XML refused');
      return null;
    }
    const read = readNewsSitemap(fetched.body, fetched.finalUrl, session.limits.maxItems);
    if (read.kind === 'index' && depth < CATALOG_MAX_SITEMAP_DEPTH) {
      const next = read.sitemaps.at(0);
      return next === undefined ? null : this.readSitemap(session, next, depth + 1);
    }
    if (read.kind === 'news' || read.kind === 'urlset') {
      const protocol =
        read.kind === 'news' ? CatalogProtocol.NEWS_SITEMAP : CatalogProtocol.SITEMAP;
      return this.done(protocol, ResearchReadRoute.FEED, fetched.finalUrl, read.items);
    }
    this.markEmpty(session, 'not a sitemap');
    return null;
  }

  private async fromGuessedFeeds(
    session: CatalogReadSession,
    origin: string,
  ): Promise<CatalogReadResult | null> {
    for (const path of CATALOG_FEED_GUESS_PATHS) {
      if (session.attempts.length >= session.limits.maxAttempts) {
        return null;
      }
      const found = await this.tryFeed(session, `${origin}${path}`);
      if (found !== null) {
        return found;
      }
    }
    return null;
  }

  private fromJsonLd(
    home: CatalogFetched | null,
    homeUrl: string,
    limits: CatalogReadLimits,
  ): CatalogReadResult | null {
    return home === null
      ? null
      : this.done(
          CatalogProtocol.JSON_LD,
          ResearchReadRoute.LIVE,
          homeUrl,
          jsonLdItems(home.jsonLd, home.finalUrl, limits.maxItems),
        );
  }

  /**
   * The page's own oEmbed answer (ADR-307, the seventh protocol): fetched only when the home page advertised it and the
   * endpoint is on the source's own site (its domain or a sub-domain), through the same fetcher as every other reader.
   * Title, author and the words of the snippet only; the markup is never kept.
   */
  private async fromOembed(
    session: CatalogReadSession,
    domain: string,
    oembedUrl: string | null,
    pageUrl: string | null,
  ): Promise<CatalogReadResult | null> {
    if (oembedUrl === null || pageUrl === null || !isOnSourceSite(oembedUrl, domain)) {
      return null;
    }
    const fetched = await this.load(session, oembedUrl, CatalogProtocol.OEMBED);
    if (fetched === null) {
      return null;
    }
    const found = this.done(
      CatalogProtocol.OEMBED,
      ResearchReadRoute.API,
      oembedUrl,
      oembedItems(fetched.body, pageUrl, 1),
    );
    if (found === null) {
      this.markEmpty(session, 'no oEmbed text');
    }
    return found;
  }

  private async fromFediverse(
    session: CatalogReadSession,
    target: CatalogReadTarget,
    origin: string,
  ): Promise<CatalogReadResult | null> {
    const nodeinfo = await this.load(
      session,
      `${origin}${CATALOG_NODEINFO_PATH}`,
      CatalogProtocol.ACTIVITYPUB,
    );
    const schema =
      nodeinfo === null ? null : nodeinfoSchemaUrl(nodeinfo.body, ACTIVITYPUB_NODEINFO_REL_PREFIX);
    if (schema !== null && new URL(schema, origin).origin === origin) {
      const info = await this.load(
        session,
        new URL(schema, origin).href,
        CatalogProtocol.ACTIVITYPUB,
      );
      const software = info === null ? null : nodeinfoSoftware(info.body);
      if (software !== null && ACTIVITYPUB_SOFTWARE_NAMES.has(software)) {
        return this.fromTimeline(session, origin);
      }
    }
    return this.fromAtproto(session, target.domain);
  }

  private async fromTimeline(
    session: CatalogReadSession,
    origin: string,
  ): Promise<CatalogReadResult | null> {
    const url = `${origin}${CATALOG_MASTODON_TIMELINE_PATH}`;
    const fetched = await this.load(session, url, CatalogProtocol.ACTIVITYPUB);
    const items =
      fetched === null ? [] : activityPubItems(fetched.body, origin, session.limits.maxItems);
    return this.done(CatalogProtocol.ACTIVITYPUB, ResearchReadRoute.API, url, items);
  }

  private async fromAtproto(
    session: CatalogReadSession,
    domain: string,
  ): Promise<CatalogReadResult | null> {
    const url = `https://${CATALOG_ATPROTO_HOST}${CATALOG_ATPROTO_FEED_PATH}?actor=${encodeURIComponent(domain)}&limit=20&filter=posts_no_replies`;
    const fetched = await this.load(session, url, CatalogProtocol.ATPROTO);
    return fetched === null
      ? null
      : this.done(
          CatalogProtocol.ATPROTO,
          ResearchReadRoute.API,
          url,
          atprotoItems(fetched.body, session.limits.maxItems),
        );
  }
}
