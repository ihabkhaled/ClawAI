import { ROUTES } from '@/constants/routes.constants';

/** The public landing page for Deep research. The signed-in jobs page is `ROUTES.DEEP_RESEARCH`. */
export const DEEP_RESEARCH_MARKETING_PATH = '/features/deep-research';

/** The registry slug: the path without its leading slash. */
export const DEEP_RESEARCH_SLUG = 'features/deep-research';

/** The short public page about how the reader behaves and how to ask us to stop. */
export const READING_THE_WEB_PATH = '/how-we-read-the-web';
export const READING_THE_WEB_SLUG = 'how-we-read-the-web';

/** When the pages' claims were last checked against the research code and the owner's decisions. */
export const DEEP_RESEARCH_REVIEW_DATE = '2026-12-17';

/**
 * LAUNCH KEY 1 of 2, the code half. While false the Deep research page is registered as PLANNED:
 * no sitemap line, no llms.txt line, no footer link, no feed item, no hreflang. Launch flips this
 * to true in the same change that turns the public setting on (key 2, read live from the plan
 * catalogue: `lib/deep-research/deep-research-launch.ts`). Both keys are needed to show the page,
 * the teasers or the pricing line; either one off and the route answers 404.
 */
export const DEEP_RESEARCH_PUBLIC_PAGE_LAUNCHED = true;

/** Where a signed-in user starts. Always localised with `localisePath`. */
export const DEEP_RESEARCH_PORTAL_PATH = ROUTES.DEEP_RESEARCH;

/** Where a new visitor creates an account. */
export const DEEP_RESEARCH_SIGN_UP_PATH = '/register';

/** The pricing page, where the live allowance sits beside each plan. */
export const DEEP_RESEARCH_PRICING_PATH = '/pricing';

/** The features hub. */
export const DEEP_RESEARCH_FEATURES_PATH = '/features';

/** Anchor ids for the in-page section nav. Stable by contract: they end up in deep links. */
export const DEEP_RESEARCH_SECTION_IDS = {
  gets: 'what-you-get',
  anatomy: 'what-a-report-looks-like',
  sources: 'where-it-looks',
  plans: 'your-plan',
  honest: 'honest-limits',
  faq: 'questions',
} as const;

export const READING_THE_WEB_SECTION_IDS = [
  'who-we-are',
  'robots-txt',
  'what-it-reads',
  'asking-us-to-stop',
  'removal',
] as const;

/** The reader's name in robots.txt groups: the product token in research-service (`ROBOTS_USER_AGENT_TOKEN`). */
export const RESEARCH_BOT_NAME = 'ClawAI-ResearchBot';
