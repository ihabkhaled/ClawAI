import { ROUTES } from '@/constants/routes.constants';

/** The public landing page for voice and video made in chat. */
export const VIDEO_IN_CHAT_MARKETING_PATH = '/features/video-in-chat';

/** The registry slug: the path without its leading slash. */
export const VIDEO_IN_CHAT_SLUG = 'features/video-in-chat';

/** When the page's claims were last checked against the owner's decisions. */
export const VIDEO_IN_CHAT_REVIEW_DATE = '2026-12-24';

/**
 * LAUNCH KEY: while false the page answers 404 and has NO registry entry (no sitemap, llms.txt, footer,
 * feed or hreflang line, and no link from any other page). The same key hides every public line about
 * video: the plan-card lines (`PlanVideoLine`), the billing notes, and the FAQ question about what a
 * video costs. Flip it to true in the same change that turns video in chat on for users, then
 * follow the "Launching" list in apps/claw-frontend/CLAUDE.md (Lighthouse URL, the lists in
 * `content-registry.utility.test.ts`, flagship-features.md, the launch-gate test).
 */
export const VIDEO_IN_CHAT_PUBLIC_PAGE_LAUNCHED = false;

/** Where a signed-in user starts: a chat. Always localised with `localisePath`. */
export const VIDEO_IN_CHAT_PORTAL_PATH = ROUTES.CHAT;

/** Where a new visitor creates an account. */
export const VIDEO_IN_CHAT_SIGN_UP_PATH = '/register';

/** The pricing page, where plans and credit are shown. */
export const VIDEO_IN_CHAT_PRICING_PATH = '/pricing';

/** Anchor ids for the in-page section nav. Stable by contract: they end up in deep links. */
export const VIDEO_IN_CHAT_SECTION_IDS = {
  gets: 'what-you-get',
  steps: 'how-a-video-is-made',
  kinds: 'filmed-and-drawn',
  honest: 'honest-limits',
  cost: 'what-it-costs',
  faq: 'questions',
} as const;
