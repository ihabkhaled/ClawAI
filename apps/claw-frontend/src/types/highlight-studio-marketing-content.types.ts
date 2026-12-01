/** One titled paragraph: a step, a kind of moment, an analysis stage, an output or a limit. */
export type HighlightStudioMarketingItem = {
  title: string;
  body: string;
};

/** One question-and-answer pair, rendered as prose and as FAQPage structured data. */
export type HighlightStudioMarketingFaqEntry = {
  question: string;
  answer: string;
};

/**
 * Everything the public Highlight Studio page says, for one language.
 *
 * Paths, section ids and the drawn figures are deliberately NOT here: they live in
 * `highlight-studio-marketing.constants.ts`, because the same fact written into thirteen
 * translations drifts in thirteen places. Prices, plan limits and free allowances are admin
 * policy and are never written into this copy.
 */
export type HighlightStudioMarketingDictionary = {
  eyebrow: string;
  title: string;
  intro: string;
  /** The launch label, in the same words as the app's new-job screen. */
  launchNote: string;
  /** Alt text of the screenshot at the top of the page. */
  heroAlt: string;
  /** Under that screenshot: what the pictures are and whose footage they show. */
  screenshotNote: string;
  openCta: string;
  signUpCta: string;
  howItWorksCta: string;
  /** The link text on the pages that lead here (features, homepage, pricing, Live). */
  teaserCta: string;
  /** The sentence beside that link. */
  teaserBody: string;
  /** The accessible name of the in-page section navigation. */
  sectionNavLabel: string;
  stepsTitle: string;
  stepsIntro: string;
  /** Five steps, in the order of `HIGHLIGHT_STUDIO_STEP_SCREENSHOTS`. A title is its picture's alt. */
  steps: readonly HighlightStudioMarketingItem[];
  platformsCta: string;
  momentsTitle: string;
  momentsIntro: string;
  moments: readonly HighlightStudioMarketingItem[];
  momentsNote: string;
  analysisTitle: string;
  analysisIntro: string;
  /** Three stages: the server scan, the web research, the judging by the picked models. */
  analysis: readonly HighlightStudioMarketingItem[];
  analysisNote: string;
  outputTitle: string;
  outputIntro: string;
  output: readonly HighlightStudioMarketingItem[];
  limitsTitle: string;
  limits: readonly HighlightStudioMarketingItem[];
  faqTitle: string;
  faq: readonly HighlightStudioMarketingFaqEntry[];
  closingTitle: string;
  closingBody: string;
};
