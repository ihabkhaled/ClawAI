/**
 * The public landing page for platform connections (ADR-324). `/plugins/connections` is the
 * signed-in portal screen, so the introduction lives under /features like Highlight Studio.
 */
export const PLATFORM_CONNECTIONS_MARKETING_PATH = '/features/platform-connections';

/** The registry slug: the path without its leading slash. SEO copy lives in platform-connections-seo.constants.ts. */
export const PLATFORM_CONNECTIONS_SLUG = 'features/platform-connections';

/** When the page's claims were last checked against ADR-324 and the QA record. */
export const PLATFORM_CONNECTIONS_REVIEW_DATE = '2026-12-23';

/**
 * THE LAUNCH GATE. While false the page is registered nowhere: no sitemap line, no llms.txt line, no
 * footer link, no feed item, no hreflang, no Lighthouse URL, and the route answers 404. Same pattern
 * as `DEEP_RESEARCH_PUBLIC_PAGE_LAUNCHED`, minus the live half (platform connections has no public
 * catalogue field). Release it in the change that proves the page's promises (review K, H7): one
 * request runs a change once, a change asks again after text the user did not write, every chat
 * mode shows the cards, Ask per tool, Stop ends a waiting approval, a platform that needs setup is
 * not offered, and one real vendor sign-in has worked. Launching also means adding the page URL
 * to `lighthouserc.json` (regenerate the PR sample) and to the list in `content-registry.utility.test.ts`.
 */
export const PLATFORM_CONNECTIONS_PUBLIC_PAGE_LAUNCHED = false;

/** Where a signed-in user manages connections. Always localised with `localisePath`. */
export const PLATFORM_CONNECTIONS_PORTAL_PATH = '/plugins/connections';

/** Where a new visitor creates an account. Always localised with `localisePath`. */
export const PLATFORM_CONNECTIONS_SIGN_UP_PATH = '/register';

/** Anchor ids for the in-page section nav. Stable by contract: they end up in deep links. */
export const PLATFORM_CONNECTIONS_SECTION_IDS = {
  steps: 'how-it-works',
  asks: 'it-asks-first',
  control: 'you-stay-in-control',
  everywhere: 'every-chat-mode',
  limits: 'limits',
  faq: 'questions',
} as const;
