// M4: a three-page crawl. Proves that following links from the home page works and stays polite.
import { siteLinks } from '../lib/discover.mjs';

export async function runM4(ctx, homePage) {
  const pagesWanted = ctx.options.crawlPages;
  const links = siteLinks(homePage).filter((anchor) => new URL(anchor.href).pathname !== '/');
  const fresh = links.filter((anchor) => !ctx.pages.has(anchor.href));
  const next = [...fresh, ...links.filter((anchor) => ctx.pages.has(anchor.href))].slice(
    0,
    pagesWanted - 1,
  );
  const targets = [homePage.url, ...next.map((anchor) => anchor.href)];
  let readPages = 0;
  for (const [index, url] of targets.entries()) {
    const page = await ctx.page(url);
    const read = page.classified.outcome === 'READ';
    readPages += read ? 1 : 0;
    ctx.addRow({
      method: 'M4',
      route: 'crawl',
      kind: `crawl-${index + 1}`,
      slot: null,
      url,
      page,
      found: index === 0 ? 'home' : 'home-link',
      reads: [],
      cls: 'LIVE',
      evidence: false,
      extra: { fields: { crawlRead: read, linksOnPage: index === 0 ? links.length : undefined } },
    });
  }
  return { readPages, total: targets.length };
}
