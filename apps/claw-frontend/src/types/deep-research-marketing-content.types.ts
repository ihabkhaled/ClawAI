/** One titled paragraph: something the visitor gets, a part of a report, a place it looks or a limit. */
export type DeepResearchMarketingItem = {
  title: string;
  body: string;
};

/** One question-and-answer pair, rendered as prose and as FAQPage structured data. */
export type DeepResearchMarketingFaqEntry = {
  question: string;
  answer: string;
};

/**
 * Everything the public Deep research page says, for one language.
 *
 * Plan allowances and the price above the allowance are NOT written here: they are read live from
 * the plan catalogue and only formatted with the `plans*` templates (`{count}`, `{price}`). No
 * provider, vendor, competitor, internal target, success rate or "all platforms" claim belongs in
 * this copy. The word "example" in `anatomyLabel` is mandatory: the outline is not a real report.
 */
export type DeepResearchMarketingDictionary = {
  eyebrow: string;
  title: string;
  intro: string;
  /** The honest scope line under the hero: what it reads and what it cannot. */
  scopeNote: string;
  openCta: string;
  signUpCta: string;
  howWeReadCta: string;
  getsCta: string;
  /** The link text and sentence on the pages that lead here (home, features, pricing). */
  teaserCta: string;
  teaserBody: string;
  sectionNavLabel: string;
  getsTitle: string;
  getsIntro: string;
  gets: readonly DeepResearchMarketingItem[];
  anatomyTitle: string;
  anatomyIntro: string;
  /** Printed on the outline card: it is an example layout, never a real report. */
  anatomyLabel: string;
  anatomy: readonly DeepResearchMarketingItem[];
  sourcesTitle: string;
  sourcesIntro: string;
  sources: readonly DeepResearchMarketingItem[];
  sourcesNote: string;
  honestTitle: string;
  honest: readonly DeepResearchMarketingItem[];
  plansTitle: string;
  plansIntro: string;
  /** Template with `{count}`. */
  plansJobs: string;
  plansUnlimited: string;
  plansNone: string;
  /** Template with `{price}`. */
  plansOverage: string;
  plansPricingCta: string;
  faqTitle: string;
  faq: readonly DeepResearchMarketingFaqEntry[];
  /** Replaces the answer of the last question (cost) once jobs are paid from credit. */
  costAnswerPaid: string;
  closingTitle: string;
  closingBody: string;
};

/** Everything the public "How we read the web" page says, for one language. */
export type ReadingTheWebDictionary = {
  eyebrow: string;
  title: string;
  intro: string;
  sectionNavLabel: string;
  /** Who we are, robots.txt, what it reads, how to ask us to stop, removal requests. Five, in that order. */
  sections: readonly DeepResearchMarketingItem[];
  contactLabel: string;
  featuresCta: string;
};
