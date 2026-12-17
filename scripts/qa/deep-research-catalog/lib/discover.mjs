// Finds the three URLs of a site (home or listing, one article or post, one search or tag page) from what the site
// itself offers: the catalogue's sample URLs, the home page, its feed and its sitemap. Nothing is guessed except the
// WordPress search address, and only when the page says it is WordPress.
import {
  extractAnchors,
  extractLinkTags,
  extractMeta,
  forEachBlock,
  forEachTag,
  parseAttributes,
} from './extract.mjs';

/** The link relation every WordPress site announces its API with. */
const WORDPRESS_API_REL = 'https://api.w.org/';

const NOT_AN_ARTICLE =
  /\/(tag|tags|category|categories|topic|topics|author|authors|page|search|login|signin|signup|register|about|contact|privacy|terms|feed|wp-json|wp-admin|cart|account|cookie|cookies|subscribe|newsletter|advertise|careers|help|faq|rss)(\/|$|\?)/iu;
const TOPIC_PAGE = /\/(tag|tags|topic|topics|category|categories|search)(\/|$|\?)/iu;
const SEARCH_FIELDS = new Set(['q', 's', 'search', 'query', 'keyword', 'keywords', 'term']);
export const SEARCH_WORD = 'news';

const hostKey = (value) => new URL(value).host.replace(/^www\./u, '').toLowerCase();

export function sameSite(a, b) {
  try {
    return hostKey(a) === hostKey(b);
  } catch {
    return false;
  }
}

function depth(url) {
  return new URL(url).pathname.split('/').filter(Boolean).length;
}

/** Same-site links in document order, deduplicated. */
export function siteLinks(homePage) {
  if (
    homePage === null ||
    homePage.result.error != null ||
    !/html/u.test(homePage.result.contentType)
  ) {
    return [];
  }
  const seen = new Set();
  return extractAnchors(homePage.result.body, homePage.result.finalUrl).filter((anchor) => {
    if (seen.has(anchor.href) || !sameSite(anchor.href, homePage.result.finalUrl)) {
      return false;
    }
    seen.add(anchor.href);
    return true;
  });
}

function looksLikeArticle(href, text) {
  const { pathname } = new URL(href);
  return (
    pathname !== '/' &&
    !NOT_AN_ARTICLE.test(pathname) &&
    text.length >= 15 &&
    (depth(href) >= 2 || /\.(html?|php|aspx?)$|\d{4,}/u.test(pathname) || text.length >= 30)
  );
}

/** `{ url, found }` or null. Catalogue sample, then home links, then the feed, then the sitemap. */
export function pickArticle(ctx, homePage) {
  const sample = ctx.site.sampleUrls?.article;
  if (sample) {
    return { url: sample, found: 'catalogue' };
  }
  const fromHome = siteLinks(homePage)
    .filter((anchor) => looksLikeArticle(anchor.href, anchor.text))
    .sort((a, b) => b.text.length - a.text.length || (a.href < b.href ? -1 : 1))[0];
  if (fromHome !== undefined) {
    return { url: fromHome.href, found: 'home-link' };
  }
  const fromFeed = ctx.found.feedItems.find((item) => sameSite(item.link, ctx.base));
  if (fromFeed !== undefined) {
    return { url: fromFeed.link, found: 'feed' };
  }
  const fromSitemap = ctx.found.sitemapUrls.find(
    (loc) =>
      sameSite(loc, ctx.base) && !NOT_AN_ARTICLE.test(new URL(loc).pathname) && depth(loc) >= 1,
  );
  return fromSitemap === undefined ? null : { url: fromSitemap, found: 'sitemap' };
}

function searchFromForms(homePage) {
  let found = null;
  forEachBlock(homePage.result.body, 'form', ({ attrs, text }) => {
    if (found !== null || (attrs.method ?? 'get').toLowerCase() !== 'get') {
      return;
    }
    let field = null;
    forEachTag(text, 'input', (tag) => {
      const input = parseAttributes(tag);
      if (
        field === null &&
        SEARCH_FIELDS.has((input.name ?? '').toLowerCase()) &&
        !['hidden', 'submit'].includes((input.type ?? 'text').toLowerCase())
      ) {
        field = input.name;
      }
    });
    if (field !== null) {
      try {
        const target = new URL(attrs.action || '/', homePage.result.finalUrl);
        target.searchParams.set(field, SEARCH_WORD);
        found = target.toString();
      } catch {
        /* bad action */
      }
    }
  });
  return found;
}

/** `{ url, found }` or null: catalogue sample, a GET search form on the home page, a tag or topic link, WordPress `?s=`. */
export function pickSearch(ctx, homePage) {
  const sample = ctx.site.sampleUrls?.search;
  if (sample) {
    return { url: sample, found: 'catalogue' };
  }
  if (
    homePage !== null &&
    homePage.result.error == null &&
    /html/u.test(homePage.result.contentType)
  ) {
    const form = searchFromForms(homePage);
    if (form !== null && sameSite(form, ctx.base)) {
      return { url: form, found: 'home-form' };
    }
    const topic = siteLinks(homePage).find(
      (anchor) =>
        TOPIC_PAGE.test(new URL(anchor.href).pathname) && new URL(anchor.href).pathname !== '/',
    );
    if (topic !== undefined) {
      return { url: topic.href, found: 'home-link' };
    }
    if (ctx.found.hints.has('wordpress')) {
      return { url: ctx.url(`/?s=${SEARCH_WORD}`), found: 'wordpress-hint' };
    }
  }
  return null;
}

/** What the home page says about the software behind it. */
export function detectHints(ctx, homePage) {
  if (
    homePage === null ||
    homePage.result.error != null ||
    !/html/u.test(homePage.result.contentType)
  ) {
    return;
  }
  const body = homePage.result.body;
  const generator = (extractMeta(body).generator ?? '').toLowerCase();
  if (
    generator.includes('wordpress') ||
    extractLinkTags(body).some((link) =>
      link.rel.split(/\s+/u).some((rel) => rel === WORDPRESS_API_REL),
    ) ||
    ctx.site.domain === 'wordpress.com' ||
    ctx.site.domain.endsWith('.wordpress.com')
  ) {
    ctx.found.hints.add('wordpress');
  }
  if (generator.includes('discourse') || body.includes('data-discourse-setup')) {
    ctx.found.hints.add('discourse');
  }
}
