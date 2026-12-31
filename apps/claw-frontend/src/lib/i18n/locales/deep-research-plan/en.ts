import type { DeepResearchPlanTranslation } from '@/types/deep-research-plan-i18n.types';

export const deepResearchPlanEn: DeepResearchPlanTranslation = {
  line: {
    credit: 'Deep research: pay as you go from your credit',
    creditKept: 'Deep research: pay as you go from your credit. Days reports are kept: {days}',
    creditKeptForever: 'Deep research: pay as you go from your credit. No automatic expiry',
    limited: 'Deep research jobs a month: {count}',
    limitedWithPrice: 'Deep research jobs a month: {count}, then {price} each',
    unlimited: 'Unlimited deep research',
  },
  admin: {
    startAllowed: 'May start Deep research (paid from credit)',
    startAllowedHelp:
      'Used once Deep research is paid from credit. Free and trial plans can never start one.',
    retentionDays: 'Days a report is kept',
    retentionHelp:
      'Empty uses the default for this plan; 0 means no automatic expiry. A change affects later jobs only.',
    retentionForever: 'No automatic expiry.',
    retentionInvalid: 'Enter a whole number from 0 to 3650, or leave it empty.',
    jobsPerMonth: 'Deep research jobs per month',
    maxCostPerJob: 'Research budget per job (USD)',
    maxCostHelp:
      'The most one included job may spend, in US dollars. The job stops there and still writes its report. Empty uses the platform default.',
    maxCostInvalid: 'Enter an amount from 0.10 to 50 dollars, or leave it empty.',
    jobSize: 'Deep research job size',
    sizeStandard: 'Standard',
    sizeLarge: 'Large',
    help: 'Empty means no cap; 0 means none. Large jobs read and study more pages.',
    jobsInvalid: 'Enter a whole number from 0 to 100000, or leave it empty for no cap.',
    priceLabel: 'Price of a job above the monthly count (USD)',
    pricePlaceholder: 'Same as the global price',
    priceHelp:
      'Leave empty to use the global price from Settings. A price here applies to this plan only, and users see it before they agree.',
    priceInvalid: 'Enter a price from 0.10 to 50, or leave it empty for the global price.',
    sizeMeans:
      'Today this size allows up to {searches} searches, {pages} pages and {minutes} minutes per job.',
    sizeMeansUnknown: 'What each size allows is set under Settings, Research (job size limits).',
  },
};
