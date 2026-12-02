import type { HighlightStudioScreenshot } from '@/types/highlight-studio-marketing.types';

/**
 * The public landing page for Highlight Studio. `/highlights` itself is the signed-in portal
 * screen, so the introduction lives under /features like Threads and Live & Video Intelligence.
 */
export const HIGHLIGHT_STUDIO_MARKETING_PATH = '/features/highlight-studio';

/** The registry slug: the path without its leading slash. SEO copy lives in highlight-studio-seo.constants.ts. */
export const HIGHLIGHT_STUDIO_SLUG = 'features/highlight-studio';

/** When the page's claims were last checked against the Highlight Studio code and decisions. */
export const HIGHLIGHT_STUDIO_REVIEW_DATE = '2026-12-01';

/** Where a signed-in user starts a job. Always localised with `localisePath`. */
export const HIGHLIGHT_STUDIO_PORTAL_PATH = '/highlights';

/** Where a new visitor creates an account. Always localised with `localisePath`. */
export const HIGHLIGHT_STUDIO_SIGN_UP_PATH = '/register';

/**
 * The platform list a pasted link is read from. Highlight Studio reads links through the same
 * live-service resolver as Live & Video Intelligence, so the page links that list instead of
 * writing a platform count of its own.
 */
export const HIGHLIGHT_STUDIO_PLATFORMS_PATH = '/features/live-intelligence/platforms';

/** The pricing page, where each plan's price sits beside its Highlight line. */
export const HIGHLIGHT_STUDIO_PRICING_PATH = '/pricing';

/** Anchor ids for the in-page section nav. Stable by contract: they end up in deep links. */
export const HIGHLIGHT_STUDIO_SECTION_IDS = {
  steps: 'how-it-works',
  moments: 'kinds-of-moments',
  analysis: 'how-it-reads-a-video',
  output: 'what-you-get',
  plans: 'limits-by-plan',
  limits: 'limits',
  faq: 'questions',
} as const;

const SCREENSHOT_BASE = '/marketing/highlight-studio';

/**
 * Real captures of the running app (2026-11-30, English), cropped to the product screen. The video in
 * them is a NASA ScienceCast, credited on the page. Retake guide:
 * docs/features/highlight-studio/marketing-screenshots.md.
 */
export const HIGHLIGHT_STUDIO_HERO_SCREENSHOT: HighlightStudioScreenshot = {
  src: `${SCREENSHOT_BASE}/finished-clips.webp`,
  width: 1104,
  height: 810,
  isNarrow: false,
};

/**
 * The screenshot of each step, in the order of the dictionary's `steps`. Step two has none: the model
 * list on that screen names models, which this page never does.
 */
export const HIGHLIGHT_STUDIO_STEP_SCREENSHOTS: ReadonlyArray<HighlightStudioScreenshot | null> = [
  { src: `${SCREENSHOT_BASE}/paste-link.webp`, width: 960, height: 276, isNarrow: false },
  null,
  { src: `${SCREENSHOT_BASE}/choose-moments.webp`, width: 960, height: 458, isNarrow: false },
  { src: `${SCREENSHOT_BASE}/job-progress.webp`, width: 840, height: 404, isNarrow: false },
  { src: `${SCREENSHOT_BASE}/clip-card.webp`, width: 352, height: 734, isNarrow: true },
];
