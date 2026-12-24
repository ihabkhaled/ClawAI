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
  closingTitle: string;
  closingBody: string;
};
