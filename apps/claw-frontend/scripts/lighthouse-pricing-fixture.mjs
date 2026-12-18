// A stand-in for auth-service's plan catalog, for the Lighthouse CI job only.
//
// Lighthouse builds and audits the frontend with no backend. /en and
// /en/pricing then render the honest "pricing unavailable" state, and the
// browser logs the 503 from /api/pricing as a console error. That cost
// best-practices 0.04 and kept the Lighthouse gate red on main from at least
// 2026-09-17. Worse, it audited the error state instead of the page users see.
//
// These plans are TEST DATA. They are never read outside that job, and real
// prices live in PlanPriceVersion rows only.
//
//   PORT=4901 SERVICE_TOKEN=lighthouse-fixture node scripts/lighthouse-pricing-fixture.mjs
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

export const CATALOG_PATH = '/api/v1/internal/plans/catalog';
export const BOARD_PATH = '/api/v1/thread-publications/public/board';

// The guest Board (/en/threads/board) is rendered from threads-service. With no backend the
// server render fell back to a client fetch whose failure was logged as a console error.
export const LIGHTHOUSE_BOARD = {
  items: [
    {
      slug: 'lighthouse-fixture-thread',
      title: 'Lighthouse fixture Thread',
      excerpt: 'Test data for the Lighthouse job. It is never shown to a real visitor.',
      contentLocale: 'en',
      publicationType: 'article',
      publishedAt: '2026-01-01T00:00:00.000Z',
      readingMinutes: 3,
      sourceCount: 2,
      likeCount: 0,
      commentCount: 0,
      viewCount: 0,
    },
  ],
  meta: { total: 1, page: 1, limit: 12, totalPages: 1 },
  didYouMean: null,
};

// One public Thread article (/en/threads/lighthouse-fixture-thread), so the article template, its
// JSON-LD and its community section are audited. The page is rendered on the server from the first
// route below; the browser then calls the rest through the build's /api/v1 rewrite. A missing
// route is a console error (best-practices), and a missing article is a 404 that fails the run.
export const ARTICLE_SLUG = LIGHTHOUSE_BOARD.items[0].slug;
export const ARTICLE_PATH = `/api/v1/thread-publications/public/${ARTICLE_SLUG}`;

export const LIGHTHOUSE_ARTICLE = {
  slug: ARTICLE_SLUG,
  title: LIGHTHOUSE_BOARD.items[0].title,
  contentLocale: 'en',
  sourceLocale: 'en',
  translated: false,
  availableLocales: ['en', 'ar'],
  publicationType: 'article',
  content: {
    markdown: [
      'This is test data for the Lighthouse job. It is long enough to render the article the way a reader sees it, with headings, a list, a table, a quote and sources.',
      '## What the page has to show',
      'A published Thread has a title, an author, a publication date, the text and the sources behind it [1]. Readers can react, comment and suggest a change [2].',
      '- A table of contents for the headings',
      '- Numbered sources at the end',
      '- A comment section below the article',
      '## A table',
      '| Part | Purpose |\n| --- | --- |\n| Article | The reviewed text |\n| Sources | Where each claim comes from |',
      '## A quote',
      '> A page that is never audited can break without anyone noticing.',
      '## What comes next',
      'The budgets for accessibility, best practices and search apply to this page exactly as they do to every other public page.',
    ].join('\n\n'),
    citations: [
      { url: 'https://example.com/source-one' },
      { url: 'https://example.org/source-two' },
    ],
  },
  publishedAt: LIGHTHOUSE_BOARD.items[0].publishedAt,
  viewCount: 12,
  readerCount: 3,
  owner: { username: 'lighthouse', displayName: 'Lighthouse Fixture' },
};

const LIGHTHOUSE_COMMENTS = {
  items: [
    {
      id: 'lighthouse-fixture-comment',
      parentId: null,
      rootId: null,
      content: 'A fixture comment, so the comment list is audited too.',
      createdAt: '2026-01-02T00:00:00.000Z',
      author: { username: 'reader', displayName: 'Fixture Reader' },
      replyTo: null,
      mentions: [],
      likes: 1,
      dislikes: 0,
      viewerReaction: null,
      replyCount: 0,
      replies: [],
      hasMoreReplies: false,
      removed: false,
      nextReplyCursor: null,
    },
  ],
  page: 1,
  pageSize: 20,
  total: 1,
  commentTotal: 1,
  totalPages: 1,
};

/** What a guest's browser asks for after the article has loaded, keyed by `METHOD path`. */
export const ARTICLE_ROUTES = {
  [`GET ${ARTICLE_PATH}`]: LIGHTHOUSE_ARTICLE,
  [`GET ${ARTICLE_PATH}/comments`]: LIGHTHOUSE_COMMENTS,
  [`GET ${ARTICLE_PATH}/reactions`]: { likes: 4, dislikes: 0, viewerReaction: null },
  [`GET ${ARTICLE_PATH}/change-requests/credits`]: [],
  [`POST ${ARTICLE_PATH}/view`]: { viewCount: 12, readerCount: 3 },
};

const price = (planId, interval, amountMinor) => ({
  id: `${planId}-${interval.toLowerCase()}`,
  planId,
  billingInterval: interval,
  currency: 'USD',
  amountMinor,
  version: 1,
  isActive: true,
});

const plan = (id, order, name, monthlyMinor, extra = {}) => ({
  id,
  slug: id,
  name,
  description: `${name} (Lighthouse fixture)`,
  displayOrder: order,
  isDefault: order === 1,
  isPopular: order === 2,
  isPublic: true,
  isActive: true,
  currency: 'USD',
  isTrial: false,
  trialDurationDays: null,
  paygCreditPercentBps: 3000,
  dailyTokenQuota: null,
  weeklyTokenQuota: null,
  monthlyTokenQuota: 1_000_000 * order,
  maxChatsPerDay: null,
  maxMessagesPerDay: null,
  maxWorkspaceConnections: order,
  maxContextPacks: 5 * order,
  maxMemoryItems: 100 * order,
  prices: [price(id, 'MONTHLY', monthlyMinor), price(id, 'YEARLY', monthlyMinor * 10)],
  features: [],
  ...extra,
});

// The Deep research fields mark the feature as launched: without them /en/features/deep-research
// answers 404 (deep-research-launch.ts), exactly as it does when auth-service hides them.
const deepResearch = (jobsPerMonth, size) => ({
  deepResearchJobsPerMonth: jobsPerMonth,
  deepResearchJobSize: size,
  deepResearchOveragePriceMicroUsd: null,
});

export const LIGHTHOUSE_PLAN_CATALOG = [
  plan('fixture-free', 1, 'Free', 0, deepResearch(2, 'STANDARD')),
  plan('fixture-pro', 2, 'Pro', 2000, deepResearch(20, 'STANDARD')),
  plan('fixture-team', 3, 'Team', 6000, deepResearch(25, 'LARGE')),
];

export function createCatalogServer(serviceToken) {
  return createServer((request, response) => {
    const path = new URL(request.url ?? '/', 'http://fixture.local').pathname;
    const publicBody =
      path === BOARD_PATH ? LIGHTHOUSE_BOARD : ARTICLE_ROUTES[`${request.method} ${path}`];
    if (publicBody !== undefined) {
      response.writeHead(200, { 'content-type': 'application/json' });
      response.end(JSON.stringify(publicBody));
      return;
    }
    if (path !== CATALOG_PATH) {
      response.writeHead(404).end();
      return;
    }
    if (request.headers.authorization !== `Service ${serviceToken}`) {
      response.writeHead(401).end();
      return;
    }
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(JSON.stringify(LIGHTHOUSE_PLAN_CATALOG));
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const port = Number(process.env['PORT'] ?? 4901);
  const token = process.env['SERVICE_TOKEN'] ?? 'lighthouse-fixture';
  createCatalogServer(token).listen(port, '127.0.0.1', () => {
    process.stdout.write(`lighthouse pricing fixture on http://127.0.0.1:${String(port)}\n`);
  });
}
