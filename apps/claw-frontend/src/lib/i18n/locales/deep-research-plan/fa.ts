import type { DeepResearchPlanTranslation } from '@/types/deep-research-plan-i18n.types';

export const deepResearchPlanFa: DeepResearchPlanTranslation = {
  line: {
    limited: 'کارهای پژوهش عمیق در ماه: {count}',
    limitedWithPrice: 'کارهای پژوهش عمیق در ماه: {count}، سپس هر کدام {price}',
    unlimited: 'پژوهش عمیق نامحدود',
  },
  admin: {
    jobsPerMonth: 'کارهای پژوهش عمیق در ماه',
    jobSize: 'اندازهٔ هر کار پژوهش عمیق',
    sizeStandard: 'استاندارد',
    sizeLarge: 'بزرگ',
    help: 'خالی یعنی بدون سقف و 0 یعنی هیچ. کارهای بزرگ صفحات بیشتری را می‌خوانند و بررسی می‌کنند.',
    jobsInvalid: 'یک عدد صحیح از 0 تا 100000 وارد کنید یا برای بدون سقف خالی بگذارید.',
  },
};
