// M3, feed readers: RSS/Atom discovery and the sitemap / news sitemap.
import { extractLinkTags, parseFeed, parseSitemap } from '../lib/extract.mjs';

const GUESSED_FEED_PATHS = ['/feed', '/rss', '/feed.xml', '/rss.xml', '/atom.xml'];
const MAX_GUESSES = 3;

function declaredFeeds(ctx, homePage) {
  const declared = [];
  if (ctx.site.feed) {
    declared.push({ url: new URL(ctx.site.feed, ctx.base).toString(), found: 'catalogue' });
  }
  if (homePage !== null && homePage.result.error == null) {
    for (const link of extractLinkTags(homePage.result.body)) {
      if (
        link.rel.includes('alternate') &&
        /(rss|atom)\+xml/u.test(link.type) &&
        !/comment/iu.test(link.href)
      ) {
        try {
          declared.push({
            url: new URL(link.href, homePage.result.finalUrl).toString(),
            found: 'home-link',
          });
        } catch {
          /* invalid href */
        }
      }
    }
  }
  return [...new Map(declared.map((entry) => [entry.url, entry])).values()].slice(0, 2);
}

async function readFeed(ctx, url, found) {
  const page = await ctx.page(url, {
    accept:
      'application/rss+xml,application/atom+xml,application/xml;q=0.9,text/xml;q=0.8,*/*;q=0.5',
  });
  const ok = page.result.error == null && page.result.status >= 200 && page.result.status < 300;
  const feed = ok ? parseFeed(page.result.body) : null;
  if (feed === null || feed.items.length === 0) {
    ctx.addRow({
      method: 'M3',
      route: 'rss',
      kind: 'feed',
      url,
      page,
      found,
      textChars: 0,
      extra: { outcome: ok ? 'THIN' : undefined, reason: ok ? 'not_a_feed' : undefined },
    });
    return false;
  }
  const total = feed.items.reduce((sum, item) => sum + item.textChars + item.title.length, 0);
  const longest = Math.max(...feed.items.map((item) => item.textChars));
  const reads = [];
  if (total >= ctx.options.minTextChars) {
    reads.push('home');
  }
  if (longest >= ctx.options.minTextChars) {
    reads.push('article');
  }
  ctx.found.feedItems.push(...feed.items.filter((item) => item.link !== ''));
  ctx.addRow({
    method: 'M3',
    route: feed.kind,
    kind: 'feed',
    url,
    page,
    reads,
    cls: 'FEED',
    evidence: feed.items.length > 0,
    found,
    textChars: total,
    extra: {
      outcome: reads.length > 0 ? 'READ' : 'THIN',
      reason: reads.length > 0 ? null : 'titles_only',
      fields: { items: feed.items.length, longestItemChars: longest },
    },
  });
  return true;
}

/** Declared feeds first; only when the site declares none are up to three common paths tried. */
export async function runFeeds(ctx, homePage) {
  const declared = declaredFeeds(ctx, homePage);
  let any = false;
  for (const entry of declared) {
    any = (await readFeed(ctx, entry.url, entry.found)) || any;
  }
  if (declared.length === 0) {
    for (const path of GUESSED_FEED_PATHS.slice(0, MAX_GUESSES)) {
      if (await readFeed(ctx, ctx.url(path), 'guessed-path')) {
        any = true;
        break;
      }
    }
  }
  return any;
}

/** robots.txt Sitemap lines, else /sitemap.xml; an index is followed one level, to one child. */
export async function runSitemap(ctx) {
  const info = await ctx.client.robotsFor(new URL(ctx.base));
  const first = info.sitemaps?.[0] ?? ctx.url('/sitemap.xml');
  let url = first;
  let found = info.sitemaps?.length > 0 ? 'robots-txt' : 'guessed-path';
  for (let depth = 0; depth < 2; depth += 1) {
    const page = await ctx.page(url, { accept: 'application/xml,text/xml;q=0.9,*/*;q=0.5' });
    const ok = page.result.error == null && page.result.status >= 200 && page.result.status < 300;
    const map = ok ? parseSitemap(page.result.body) : null;
    if (map === null) {
      ctx.addRow({
        method: 'M3',
        route: 'sitemap',
        kind: 'sitemap',
        url,
        page,
        found,
        textChars: 0,
        extra: { outcome: ok ? 'THIN' : undefined, reason: ok ? 'not_a_sitemap' : undefined },
      });
      return;
    }
    const titleChars = map.newsTitles.reduce((sum, title) => sum + title.length, 0);
    ctx.addRow({
      method: 'M3',
      route: map.newsTitles.length > 0 ? 'news-sitemap' : 'sitemap',
      kind: 'sitemap',
      url,
      page,
      evidence: map.urls.length > 0,
      found,
      textChars: titleChars,
      extra: {
        outcome: map.urls.length > 0 ? 'READ' : 'THIN',
        reason: map.urls.length > 0 ? null : 'empty_sitemap',
        fields: { urls: map.urls.length, sitemapKind: map.kind },
      },
    });
    if (map.kind === 'urlset') {
      ctx.found.sitemapUrls.push(...map.urls.map((entry) => entry.loc));
      ctx.found.newsTitles += map.newsTitles.length;
      return;
    }
    const child =
      map.urls.find((entry) => /news|post|article|story/iu.test(entry.loc)) ?? map.urls[0];
    if (child === undefined) {
      return;
    }
    url = child.loc;
    found = 'sitemap-index';
  }
}
