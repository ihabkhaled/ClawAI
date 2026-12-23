/** One titled paragraph: a step, a rule, a mode or a limit. */
export type PlatformConnectionsMarketingItem = {
  title: string;
  body: string;
};

/** One question-and-answer pair, rendered as prose and as FAQPage structured data. */
export type PlatformConnectionsMarketingFaqEntry = {
  question: string;
  answer: string;
};

/**
 * Everything the public platform-connections page says, for one language.
 *
 * Paths and section ids are NOT here (`platform-connections-marketing.constants.ts`). The page names
 * no platform and no plan number: the list of platforms that work is the one inside the app, and
 * the allowance is the plan's own.
 */
export type PlatformConnectionsMarketingDictionary = {
  eyebrow: string;
  title: string;
  intro: string;
  /** The honest status line: platforms are added one at a time, none is named here. */
  statusNote: string;
  openCta: string;
  signUpCta: string;
  howItWorksCta: string;
  sectionNavLabel: string;
  stepsTitle: string;
  stepsIntro: string;
  /** Four steps: ask, connect, allow, answer. */
  steps: readonly PlatformConnectionsMarketingItem[];
  asksTitle: string;
  asksIntro: string;
  /** Four rules: read, change, delete, text the user did not write. */
  asks: readonly PlatformConnectionsMarketingItem[];
  controlTitle: string;
  controlIntro: string;
  control: readonly PlatformConnectionsMarketingItem[];
  everywhereTitle: string;
  everywhereIntro: string;
  everywhere: readonly PlatformConnectionsMarketingItem[];
  limitsTitle: string;
  limits: readonly PlatformConnectionsMarketingItem[];
  faqTitle: string;
  faq: readonly PlatformConnectionsMarketingFaqEntry[];
  closingTitle: string;
  closingBody: string;
};
