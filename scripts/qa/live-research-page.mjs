#!/usr/bin/env node
// Headless live check of the research engine's public page (rule 66). Opens no window.
//   node scripts/qa/live-research-page.mjs [--base https://claw.local] [--out <screenshot dir>]
// Exit 0 = every check passed. Screenshots: 390x844, 844x390 and 1440x900 in English and Arabic.
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { chromium } from 'playwright';

const argument = (name, fallback) => {
  const at = process.argv.indexOf(name);
  return at === -1 ? fallback : process.argv[at + 1];
};
const BASE = argument('--base', 'https://claw.local');
const OUT = argument('--out', join(tmpdir(), 'research-page-shots'));
const SLUG = '/features/narrated-research-and-web-crawling';
const LOCALES = ['en', 'ar', 'de', 'es', 'fa', 'fr', 'hi', 'it', 'ja', 'pt', 'ru', 'th', 'zh'];
const RTL = new Set(['ar', 'fa']);
const NEW_SECTIONS = [
  'it-searches-for-what-you-mean',
  'only-links-with-proof',
  'how-sources-are-checked',
  'captions-and-further-links',
  'when-the-model-asks-for-more',
  'where-the-deeper-research-applies',
];
const LAST_SECTION = `#${NEW_SECTIONS.at(-1)}`;
const FAQ_COUNT = 8;
const VIEWS = ['en', 'ar'].flatMap((locale) =>
  [
    [390, 844],
    [844, 390],
    [1440, 900],
  ].map(([width, height]) => ({ locale, width, height })),
);
const NAVIGATION = { waitUntil: 'domcontentloaded', timeout: 180_000 };
const failures = [];

function check(label, passed, detail = '') {
  console.log(`${passed ? 'PASS' : 'FAIL'} ${label}${detail ? ` - ${detail}` : ''}`);
  if (!passed) {
    failures.push(label);
  }
}

function readPage({ sections, slug }) {
  const root = document.documentElement;
  const graphs = [...document.querySelectorAll('script[type="application/ld+json"]')].flatMap(
    (node) => {
      const data = JSON.parse(node.textContent || '{}');
      return data['@graph'] || [data];
    },
  );
  const outside = (node) => {
    const box = node.getBoundingClientRect();
    return box.right > root.clientWidth + 1 || box.left < -1;
  };
  return {
    h1: document.querySelectorAll('h1').length,
    dir: root.dir,
    overflow: root.scrollWidth - root.clientWidth,
    missing: sections.filter((id) => !document.getElementById(id)),
    clipped: [...document.querySelectorAll('.editorial-comparison :is(p, h2)')].filter(outside)
      .length,
    faq: graphs.find((node) => node['@type'] === 'FAQPage')?.mainEntity.length ?? 0,
    types: graphs.map((node) => node['@type']),
    canonical: document.querySelector('link[rel="canonical"]')?.href ?? '',
    alternates: document.querySelectorAll('link[rel="alternate"][hreflang]').length,
    noindex: /noindex/.test(document.querySelector('meta[name="robots"]')?.content ?? ''),
    openGraphImage: Boolean(document.querySelector('meta[property="og:image"]')),
    shotsWithoutAlt: [...document.querySelectorAll('.editorial-comparison img')].filter(
      (image) => !image.closest('[data-video-id]') && !image.alt,
    ).length,
    footerLink: Boolean(document.querySelector(`footer a[href$="${slug}"]`)),
    rawKeys: document.body.innerText.match(/\b(marketing|features|common)(\.[a-zA-Z]+){2,}/g) ?? [],
  };
}

async function open(page, locale) {
  const response = await page.goto(`${BASE}/${locale}${SLUG}`, NAVIGATION);
  check(`${locale} status 200`, response.status() === 200, String(response.status()));
  await page.waitForSelector(LAST_SECTION, { timeout: 120_000 });
  const data = await page.evaluate(readPage, { sections: NEW_SECTIONS, slug: SLUG });
  check(`${locale} one h1`, data.h1 === 1, String(data.h1));
  check(`${locale} direction`, (data.dir === 'rtl') === RTL.has(locale), data.dir);
  check(`${locale} new sections`, data.missing.length === 0, data.missing.join(', '));
  check(`${locale} no sideways scroll`, data.overflow <= 0, `${String(data.overflow)}px`);
  check(`${locale} no clipped text`, data.clipped === 0, String(data.clipped));
  check(`${locale} FAQ data`, data.faq === FAQ_COUNT, String(data.faq));
  check(`${locale} no raw keys`, data.rawKeys.length === 0, data.rawKeys.slice(0, 3).join(', '));
  check(`${locale} indexable`, !data.noindex);
  return data;
}

async function checkView(browser, { locale, width, height }) {
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width, height },
  });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  page.on('pageerror', (error) => errors.push(String(error)));
  const name = `${locale}-${String(width)}x${String(height)}`;
  const data = await open(page, locale);
  check(`${name} canonical`, data.canonical.endsWith(`/${locale}${SLUG}`), data.canonical);
  check(`${name} hreflang`, data.alternates >= LOCALES.length, String(data.alternates));
  check(`${name} share image`, data.openGraphImage);
  check(`${name} screenshots have alt`, data.shotsWithoutAlt === 0);
  check(`${name} footer link`, data.footerLink);
  check(`${name} no Product data`, !data.types.includes('Product'));
  await page.screenshot({ path: join(OUT, `${name}.png`) });
  await page.locator(LAST_SECTION).scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(OUT, `${name}-new-sections.png`) });
  const video = '[data-video-id="research-rounds"]';
  check(`${name} video waits for a click`, (await page.locator(`${video} video`).count()) === 0);
  // The button is server-rendered: a click before React attaches to it is lost (slow dev server).
  await page.waitForFunction(
    (selector) => {
      const button = document.querySelector(selector);
      return button !== null && Object.keys(button).some((key) => key.startsWith('__reactProps'));
    },
    `${video} button`,
    { timeout: 90_000 },
  );
  await page.locator(`${video} button`).click();
  await page.waitForSelector(`${video} video`, { timeout: 20_000 });
  check(`${name} video plays after the click`, true);
  check(`${name} no console errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
  await context.close();
}

async function checkLinksAndDiscovery(browser) {
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 390, height: 844 },
  });
  const page = await context.newPage();
  for (const locale of LOCALES) {
    await open(page, locale);
  }
  for (const source of [
    '/en/use-cases/research-and-fact-finding',
    '/en/learn/how-ai-tool-calling-works',
    '/en/features',
  ]) {
    await page.goto(`${BASE}${source}`, NAVIGATION);
    await page.waitForSelector('h1', { timeout: 120_000 });
    const links = await page.locator(`a[href$="${SLUG}"]:not(footer a)`).count();
    check(`${source} links to the page`, links > 0, String(links));
  }
  const read = async (path) =>
    (await context.request.get(`${BASE}${path}`, { timeout: 180_000 })).text();
  check('llms.txt lists the page', (await read('/llms.txt')).includes(SLUG));
  await context.close();
}

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ headless: true });
try {
  for (const view of VIEWS) {
    await checkView(browser, view);
  }
  await checkLinksAndDiscovery(browser);
} finally {
  await browser.close();
}
console.log(`screenshots: ${OUT}`);
console.log(failures.length === 0 ? 'ALL PASS' : `${String(failures.length)} FAILED`);
process.exit(failures.length === 0 ? 0 : 1);
