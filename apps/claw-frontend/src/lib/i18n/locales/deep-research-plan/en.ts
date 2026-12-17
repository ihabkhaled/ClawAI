import type { DeepResearchPlanTranslation } from '@/types/deep-research-plan-i18n.types';

export const deepResearchPlanEn: DeepResearchPlanTranslation = {
  line: {
    limited: 'Deep research jobs a month: {count}',
    limitedWithPrice: 'Deep research jobs a month: {count}, then {price} each',
    unlimited: 'Unlimited deep research',
  },
  admin: {
    jobsPerMonth: 'Deep research jobs per month',
    jobSize: 'Deep research job size',
    sizeStandard: 'Standard',
    sizeLarge: 'Large',
    help: 'Empty means no cap; 0 means none. Large jobs read and study more pages.',
    jobsInvalid: 'Enter a whole number from 0 to 100000, or leave it empty for no cap.',
  },
};
