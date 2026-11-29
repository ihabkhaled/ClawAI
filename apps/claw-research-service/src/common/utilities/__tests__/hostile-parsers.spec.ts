import { describe, expect, it } from 'vitest';

import { harvestProse } from '../../../modules/fetch/utilities/prose-harvest.utility';
import { ArticleExtractor } from '../../../modules/scrape/adapters/article.extractor';
import { DocsExtractor } from '../../../modules/scrape/adapters/docs.extractor';
import { GenericHtmlExtractor } from '../../../modules/scrape/adapters/generic-html.extractor';
import { TableExtractor } from '../../../modules/scrape/adapters/table.extractor';
import {
  BING_RSS_ITEM_CLOSE_RE,
  BING_RSS_ITEM_OPEN_RE,
  BING_RSS_TITLE_CLOSE_RE,
  BING_RSS_TITLE_OPEN_RE,
} from '../../../modules/search/constants/bing-rss.constants';
import { duckDuckGoResults } from '../../../modules/search/utilities/duckduckgo-html.utility';
import { filterPromptInjection } from '../content-safety.utility';
import { parseFeedXml } from '../feed.utility';
import { lazySpans } from '../lazy-span.utility';
import { parseSitemapXml } from '../sitemap.utility';

// 2026-11-29: the feed, sitemap, scraper and safety-check patterns rescanned a page from every
// opening tag that never closed. Each hostile input is about 400 KB and must finish in a second.
const BUDGET_MS = 1000;
const SIZE = 400_000;
const repeated = (piece: string): string => piece.repeat(Math.ceil(SIZE / piece.length));

const SCRAPERS = [
  new ArticleExtractor(),
  new DocsExtractor(),
  new TableExtractor(),
  new GenericHtmlExtractor(),
];
const SCRAPE_PAGES = [
  repeated('<'),
  repeated('<p>'),
  repeated('<h1>'),
  repeated('<nav>'),
  repeated('<aside>'),
  repeated('<title>'),
  repeated('<table><tr><td>'),
  `<table><tr>${repeated('<td>')}</tr></table>`,
];

const within = (work: () => unknown): void => {
  const started = performance.now();
  work();
  expect(performance.now() - started).toBeLessThan(BUDGET_MS);
};

describe('parse time on hostile input', () => {
  it.each(SCRAPERS.map((scraper) => [scraper.profileName, scraper] as const))(
    'the %s scraper',
    (_name, scraper) => {
      for (const html of SCRAPE_PAGES) {
        within(() => scraper.extract({ html, url: 'https://example.com/' } as never));
      }
    },
    120_000,
  );

  it.each([
    ['feed items', `<rss>${repeated('<item>')}`],
    ['feed titles', `<rss><item>${repeated('<title>')}</item>`],
    ['atom root', repeated('<feed ')],
    [
      'atom links',
      `<feed xmlns="http://www.w3.org/2005/Atom"><entry>${repeated('<link ')}</entry>`,
    ],
  ])('a feed of unclosed %s', (_name, xml) => within(() => parseFeedXml(xml)), 120_000);

  it.each([
    ['url entries', `<urlset>${repeated('<url>')}`],
    ['locations', `<urlset><url>${repeated('<loc>')}</url>`],
    ['alternate links', `<urlset><url><loc>https://a.example/</loc>${repeated('<link ')}</url>`],
    ['sitemap index entries', `<sitemapindex>${repeated('<sitemap>')}`],
    ['end tags', `<urlset><url><loc>x${repeated('</loc ')}`],
  ])('a sitemap of unclosed %s', (_name, xml) => within(() => parseSitemapXml(xml)), 120_000);

  it.each([
    ['result links with no snippet', repeated('<a class="result__a" href="x">t</a>')],
    ['unfinished anchors', repeated('<a ')],
    ['hrefs that run past their tags', repeated('<a class="result__a" href="a>b')],
  ])(
    'a DuckDuckGo page of %s',
    (_name, html) => within(() => [...duckDuckGoResults(html)]),
    120_000,
  );

  it('a Bing RSS answer of unclosed items and titles', () => {
    within(() => [...lazySpans(repeated('<item>'), BING_RSS_ITEM_OPEN_RE, BING_RSS_ITEM_CLOSE_RE)]);
    within(() => [
      ...lazySpans(`<item>${repeated('<title>')}`, BING_RSS_TITLE_OPEN_RE, BING_RSS_TITLE_CLOSE_RE),
    ]);
  }, 120_000);

  it('page data strings full of unclosed tags', () => {
    within(() => harvestProse([`Some words that read like prose, ${repeated('<a')}`], 10_000));
  }, 120_000);

  it('the injection check on repeated system tags', () => {
    within(() => filterPromptInjection(repeated('<system ')));
  }, 120_000);
});
