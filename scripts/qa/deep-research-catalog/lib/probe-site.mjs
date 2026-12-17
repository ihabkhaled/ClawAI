// One site, start to finish. Rows are returned, never written here.
import { detectHints, pickArticle, pickSearch } from './discover.mjs';
import { SiteContext } from './site-context.mjs';
import { computeVerdict } from './verdict.mjs';
import { runM1 } from '../methods/m1-plain.mjs';
import { m2Availability, runM2 } from '../methods/m2-fetch-route.mjs';
import { runAtProtocol, runDiscourse, runFederation, runWordPress } from '../methods/m3-apis.mjs';
import { runJsonLd, runOembed } from '../methods/m3-article.mjs';
import { runFeeds, runSitemap } from '../methods/m3-feeds.mjs';
import { runM4 } from '../methods/m4-crawl.mjs';
import { runM5 } from '../methods/m5-site-search.mjs';

const NEWS_LIKE = new Set(['news', 'agency', 'reference']);
// A name with no address at the apex may still answer on `www.`; a home resolver can also fail a live outlet once.
const NO_ADDRESS_REASONS = new Set(['enotfound', 'eai_again']);
const CONTINUE_AFTER_HOME = new Set(['READ', 'THIN', 'ROBOTS']);

export async function probeSite(site, { client, options, engines = [] }) {
  const ctx = new SiteContext({ site, client, options });
  let homeUrl = site.sampleUrls?.home ?? `${ctx.base}/`;
  let home = await runM1(ctx, 'home', homeUrl, site.sampleUrls?.home ? 'catalogue' : 'domain');
  const canTryWww =
    site.sampleUrls?.home === undefined &&
    site.baseUrl === undefined &&
    !site.domain.startsWith('www.') &&
    home.classified.outcome === 'DEAD' &&
    NO_ADDRESS_REASONS.has(home.classified.reason ?? '');
  if (canTryWww) {
    // One more request, on the www name; its row replaces the apex row so the site has one home row.
    ctx.rows.pop();
    ctx.base = `https://www.${site.domain}`;
    homeUrl = `${ctx.base}/`;
    home = await runM1(ctx, 'home', homeUrl, 'domain_www');
  }
  const homeInfo = { outcome: home.classified.outcome, reason: home.classified.reason };
  if (!CONTINUE_AFTER_HOME.has(home.classified.outcome)) {
    ctx.stop = homeInfo;
  }

  if (ctx.stop === null) {
    detectHints(ctx, home);
    const foundFeed = await runFeeds(ctx, home);
    await runSitemap(ctx);
    const type = (site.sourceType ?? '').toLowerCase();
    if (ctx.found.hints.has('wordpress') || !foundFeed) {
      await runWordPress(ctx);
    }
    if (ctx.found.hints.has('discourse') || type === 'forum') {
      await runDiscourse(ctx);
    }
    if (!NEWS_LIKE.has(type) && (type !== '' || site.protocols?.length > 0)) {
      await runFederation(ctx);
    }
    if (site.protocols?.includes('atproto') || site.domain === 'bsky.app') {
      await runAtProtocol(ctx);
    }

    const articleChoice = pickArticle(ctx, home);
    const article =
      articleChoice === null
        ? null
        : await runM1(ctx, 'article', articleChoice.url, articleChoice.found);
    if (articleChoice === null) {
      ctx.skipped('M1', 'plain', 'article', 'no_article_url_found', 'article');
    }
    const searchChoice = pickSearch(ctx, home);
    if (searchChoice !== null) {
      await runM1(ctx, 'search', searchChoice.url, searchChoice.found);
    }
    if (searchChoice === null) {
      ctx.skipped('M1', 'plain', 'search', 'no_search_or_tag_page_found', 'search');
    }
    runJsonLd(ctx, 'article', article);
    await runOembed(ctx, [article, home]);
    await runM4(ctx, home);

    const m2 = m2Availability(options);
    if (m2.enabled) {
      for (const [slot, choice] of [
        ['home', { url: homeUrl }],
        ['article', articleChoice],
        ['search', searchChoice],
      ]) {
        if (choice !== null) {
          await runM2(ctx, slot, choice.url);
        }
      }
    }
    if (engines.length > 0) {
      await runM5(ctx, engines);
    }
  } else if (engines.length > 0) {
    // A blocked or dead site can still be found: search discovery never touches the site.
    await runM5(ctx, engines);
  }

  const verdict = computeVerdict(ctx.rows, homeInfo);
  const summary = {
    kind: 'site',
    site: site.domain,
    name: site.name ?? site.domain,
    countries: site.countries ?? [],
    sourceType: site.sourceType ?? null,
    ...verdict,
    homeOutcome: homeInfo.outcome,
    homeReason: homeInfo.reason,
    robotsHome: home.result.robots?.verdict ?? 'NOT_CHECKED',
    pagesFetched: ctx.pages.size,
    ms: Date.now() - ctx.started,
    probedAt: new Date().toISOString(),
  };
  return [...ctx.rows, summary];
}
