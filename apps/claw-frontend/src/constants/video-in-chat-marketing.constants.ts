import { ROUTES } from '@/constants/routes.constants';
import { TextDirection } from '@/enums/text-direction.enum';
import type {
  VideoInChatDemo,
  VideoInChatShot,
} from '@/types/video-in-chat-marketing-content.types';

/** The public landing page for voice and video made in chat. */
export const VIDEO_IN_CHAT_MARKETING_PATH = '/features/video-in-chat';

/** The registry slug: the path without its leading slash. */
export const VIDEO_IN_CHAT_SLUG = 'features/video-in-chat';

/** When the page's claims were last checked against the owner's decisions. */
export const VIDEO_IN_CHAT_REVIEW_DATE = '2026-12-24';

/**
 * LAUNCH KEY: true since videos of several scenes passed a live test on production (2026-12-24). Set it to
 * false to take the public page, its sitemap, llms.txt, footer and teaser lines, the plan-card lines
 * (`PlanVideoLine`) and the video FAQ question down together.
 */
export const VIDEO_IN_CHAT_PUBLIC_PAGE_LAUNCHED = true;

/** Where a signed-in user starts: a chat. Always localised with `localisePath`. */
export const VIDEO_IN_CHAT_PORTAL_PATH = ROUTES.CHAT;

/** Where a new visitor creates an account. */
export const VIDEO_IN_CHAT_SIGN_UP_PATH = '/register';

/** The pricing page, where plans and credit are shown. */
export const VIDEO_IN_CHAT_PRICING_PATH = '/pricing';

/** Anchor ids for the in-page section nav. Stable by contract: they end up in deep links. */
export const VIDEO_IN_CHAT_SECTION_IDS = {
  demo: 'videos',
  screens: 'in-the-chat',
  gets: 'what-you-get',
  steps: 'how-a-video-is-made',
  kinds: 'filmed-and-drawn',
  honest: 'honest-limits',
  cost: 'what-it-costs',
  faq: 'questions',
} as const;

const DEMO_BASE = '/marketing/videos/video-in-chat';

/**
 * Two videos made by asking in a ClawAI chat on production (2026-12-24), unedited. The spoken lines are
 * the captions of each project, so they stay in the language the video speaks on every locale.
 */
export const VIDEO_IN_CHAT_FILMED_DEMO: VideoInChatDemo = {
  id: 'video-in-chat-filmed',
  src: `${DEMO_BASE}-filmed.mp4`,
  posterSrc: `${DEMO_BASE}-filmed-poster.jpg`,
  width: 1280,
  height: 720,
  durationLabel: '0:10',
  spokenLang: 'ar-EG',
  spokenDir: TextDirection.RTL,
  spokenLines: ['في حاجات صغيرة بتفرّح القلب أوي.', 'قهوة وبحر، يوم حلو.'],
};

export const VIDEO_IN_CHAT_DRAWN_DEMO: VideoInChatDemo = {
  id: 'video-in-chat-drawn',
  src: `${DEMO_BASE}-drawn.mp4`,
  posterSrc: `${DEMO_BASE}-drawn-poster.jpg`,
  width: 1280,
  height: 720,
  durationLabel: '0:15',
  spokenLang: 'en',
  spokenDir: TextDirection.LTR,
  spokenLines: [
    'How rain forms. A quick look.',
    'The water cycle has three main steps.',
    'The sun heats water. It rises as vapor.',
    'High up, vapor cools and forms clouds.',
    'Droplets grow heavy and fall as rain.',
  ],
};

/** Screenshots of the video card from the running app, at their true size. */
export const VIDEO_IN_CHAT_FILMED_SHOT: VideoInChatShot = {
  src: '/marketing/video-in-chat/card-filmed.webp',
  width: 574,
  height: 631,
};

export const VIDEO_IN_CHAT_DRAWN_SHOT: VideoInChatShot = {
  src: '/marketing/video-in-chat/card-drawn.webp',
  width: 574,
  height: 559,
};
