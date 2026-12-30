import type { PlanAffordabilityTranslation } from '@/types/plan-affordability-i18n.types';

export const planAffordabilityEn: PlanAffordabilityTranslation = {
  title: 'Models each plan can afford',
  description:
    'A plan shows a model only if its monthly model credit buys enough tokens of it. The highest priced plan shows every model. Your overrides win. Credit a user bought and has not spent also counts for that user.',
  link: 'Affordable models',
  ruleOff: 'The rule is off: no plan loses a model yet. Turn it on in Settings.',
  ruleOn: 'The rule is on. These models are hidden now.',
  tokensLabel: 'Tokens the credit must buy',
  inputShareLabel: 'Input share of the blended price (%)',
  periodLabel: 'Period (days)',
  preview: 'Preview',
  settingsLink: 'Open settings',
  pricesUnavailable:
    'The price list could not be read, so hidden models cannot be listed. While the rule is on and prices stay unread, plans with a money limit get no model.',
  topPlan: 'Highest priced plan: shows every model.',
  budget: 'Model credit per month: {amount}',
  noLimit: 'No money limit: shows every model.',
  hiddenTitle: 'Hidden models ({count})',
  noneHidden: 'No model is hidden.',
  buys: 'buys {tokens} of {needed} tokens',
  hiddenByAdmin: 'hidden by you',
  alwaysShow: 'Always show',
  alwaysHide: 'Always hide a model',
  overridesTitle: 'Your overrides',
  remove: 'Remove',
  automatic: 'Automatic',
  show: 'Always show',
  hide: 'Always hide',
  saved: 'Saved',
  error: 'Something went wrong',
  loading: 'Loading…',
};
