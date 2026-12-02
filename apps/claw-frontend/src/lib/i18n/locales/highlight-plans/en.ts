import type { HighlightPlansLocaleTranslation } from '@/types/highlight-plans-i18n.types';
import { fillPluralForms } from '@/utilities/plural-forms.utility';

export const highlightPlansEn: HighlightPlansLocaleTranslation = {
  jobsPerMonth: fillPluralForms({
    one: '{count} Highlight job a month',
    other: '{count} Highlight jobs a month',
  }),
  unlimitedJobsPerMonth: 'Unlimited Highlight jobs a month',
  pricingLine: '{jobs}, videos up to {duration}',
  marketing: {
    title: 'Highlight Studio limits on every plan',
    intro:
      'What each plan can do in Highlight Studio. These figures are read live from ClawAI’s current settings, so they are always the ones that apply today.',
    note: 'Each figure is a ceiling, not a promise: a video may hold fewer strong moments than the clip limit. Prices are not listed here: you see an estimate before every job starts.',
    pricingCta: 'See plans and prices',
    jobsPerMonth: 'Jobs a month',
    jobsPerDay: 'Jobs a day',
    longestVideo: 'Longest video',
    clipsPerJob: 'Clips per job',
    outputQuality: 'Clip quality up to',
    unlimited: 'Unlimited',
  },
  app: {
    title: 'Your Highlight limits',
    jobsUsed: fillPluralForms({
      one: '{used} of {count} Highlight job used this month',
      other: '{used} of {count} Highlight jobs used this month',
    }),
    jobsUsedUnlimited: fillPluralForms({
      one: '{count} Highlight job used this month, with no monthly limit',
      other: '{count} Highlight jobs used this month, with no monthly limit',
    }),
    longestVideo: 'Longest video: {duration}',
    clipsPerJob: fillPluralForms({
      one: 'Up to {count} clip per job',
      other: 'Up to {count} clips per job',
    }),
    jobsPerDay: fillPluralForms({
      one: 'Up to {count} job a day',
      other: 'Up to {count} jobs a day',
    }),
    comparedToggle: 'Compare plans',
    comparedIntro: 'The Highlight limits of every plan. Your plan is marked.',
    comparedCaption: 'Highlight limits by plan',
    columnPlan: 'Plan',
    columnJobs: 'Jobs a month',
    columnVideo: 'Longest video',
    columnClips: 'Clips per job',
    unlimited: 'Unlimited',
    yourPlan: 'Your plan',
    loading: 'Loading the plans…',
    error: 'The plan comparison could not be loaded right now.',
    planLink: 'See your plan and the upgrade options',
  },
};
