import type { Locale } from '@/enums/locale.enum';
import type { TextDirection } from '@/enums/text-direction.enum';

/** One titled paragraph: something the visitor gets, a step, a kind of video, a limit or a price rule. */
export type VideoInChatMarketingItem = {
  title: string;
  body: string;
};

/** One question-and-answer pair, rendered as prose and as FAQPage structured data. */
export type VideoInChatMarketingFaqEntry = {
  question: string;
  answer: string;
};

/** One video the product made: the file, and the words spoken in it, in their own language. */
export type VideoInChatDemo = {
  id: string;
  src: string;
  posterSrc: string;
  width: number;
  height: number;
  /** The file's length as a clock, `0:10`; the structured data reads its seconds from it. */
  durationLabel: string;
  spokenLang: string;
  spokenDir: TextDirection;
  spokenLines: readonly string[];
};

/** A screenshot with its true pixel size, so the page reserves its box. */
export type VideoInChatShot = {
  src: string;
  width: number;
  height: number;
};

export type VideoInChatShowcaseProps = {
  content: VideoInChatMarketingDictionary;
};

export type VideoInChatTeaserProps = {
  locale: Locale;
};

/**
 * Everything the public "Voice and video in chat" page says, for one language.
 *
 * Honest claims only: up to 60 seconds today (an admin setting that can be raised later, so the
 * copy says "today"), the model the user chooses (such as Claude, GPT or Gemini) writes and directs, partner models film and speak. No vendor,
 * competitor, price, plan allowance or success-rate claim belongs here: plan facts live on the
 * pricing page and are only linked.
 */
export type VideoInChatMarketingDictionary = {
  eyebrow: string;
  title: string;
  intro: string;
  /** The honest scope line under the hero. */
  scopeNote: string;
  openCta: string;
  signUpCta: string;
  getsCta: string;
  pricingCta: string;
  /** The link text and sentence on the pages that lead here (features, pricing). */
  teaserCta: string;
  teaserBody: string;
  sectionNavLabel: string;
  getsTitle: string;
  getsIntro: string;
  gets: readonly VideoInChatMarketingItem[];
  stepsTitle: string;
  stepsIntro: string;
  steps: readonly VideoInChatMarketingItem[];
  kindsTitle: string;
  kindsIntro: string;
  kinds: readonly VideoInChatMarketingItem[];
  honestTitle: string;
  honest: readonly VideoInChatMarketingItem[];
  costTitle: string;
  costIntro: string;
  cost: readonly VideoInChatMarketingItem[];
  faqTitle: string;
  faq: readonly VideoInChatMarketingFaqEntry[];
  /** The two videos the product made, shown as they came out. */
  demoTitle: string;
  demoIntro: string;
  filmedDemoTitle: string;
  filmedDemoBody: string;
  drawnDemoTitle: string;
  drawnDemoBody: string;
  transcriptLabel: string;
  /** The real screenshots of the video card in chat. */
  shotsTitle: string;
  filmedShotAlt: string;
  filmedShotCaption: string;
  drawnShotAlt: string;
  drawnShotCaption: string;
  closingTitle: string;
  closingBody: string;
};
