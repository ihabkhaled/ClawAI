import type { PluralForms } from '@/types/plugin-qa-fixes-i18n.types';

/**
 * The `highlightPlans` namespace (`lib/i18n/locales/highlight-plans/<locale>.ts`): how the Highlight
 * limits of every plan are worded on the public Highlight Studio page, the pricing cards and the
 * Highlight pages of the app. One file per locale, so a missing key is a type error.
 *
 * No number is written into any of these strings. Every figure comes from the live policy
 * (`GET /highlights/plans`, `GET /highlights/config`) and is formatted with `Intl` at render time.
 */
export type HighlightPlansLocaleTranslation = {
  /** `{count}` Highlight jobs a month (one counted phrase, plural by the language). */
  jobsPerMonth: PluralForms;
  /** The same sentence for a plan with no monthly cap (`jobsPerMonth: null`). */
  unlimitedJobsPerMonth: string;
  /** The line on a pricing card: `{jobs}` and `{duration}`, joined with the language's own punctuation. */
  pricingLine: string;
  marketing: {
    title: string;
    intro: string;
    note: string;
    pricingCta: string;
    jobsPerMonth: string;
    jobsPerDay: string;
    longestVideo: string;
    clipsPerJob: string;
    outputQuality: string;
    unlimited: string;
  };
  app: {
    title: string;
    /** `{used}` of `{count}` jobs used this month (plural by the limit). */
    jobsUsed: PluralForms;
    /** `{count}` jobs used this month, no monthly limit (plural by the jobs used). */
    jobsUsedUnlimited: PluralForms;
    /** `{duration}`. */
    longestVideo: string;
    /** Up to `{count}` clips per job. */
    clipsPerJob: PluralForms;
    /** Today's limit: `{count}` jobs a day. */
    jobsPerDay: PluralForms;
    comparedToggle: string;
    comparedIntro: string;
    comparedCaption: string;
    columnPlan: string;
    columnJobs: string;
    columnVideo: string;
    columnClips: string;
    unlimited: string;
    yourPlan: string;
    loading: string;
    error: string;
    planLink: string;
  };
};
