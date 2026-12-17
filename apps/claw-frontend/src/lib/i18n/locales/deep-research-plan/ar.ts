import type { DeepResearchPlanTranslation } from '@/types/deep-research-plan-i18n.types';

export const deepResearchPlanAr: DeepResearchPlanTranslation = {
  line: {
    limited: 'مهام البحث المعمّق في الشهر: {count}',
    limitedWithPrice: 'مهام البحث المعمّق في الشهر: {count}، ثم {price} لكل مهمة',
    unlimited: 'بحث معمّق غير محدود',
  },
  admin: {
    jobsPerMonth: 'مهام البحث المعمّق في الشهر',
    jobSize: 'حجم مهمة البحث المعمّق',
    sizeStandard: 'قياسي',
    sizeLarge: 'كبير',
    help: 'الفارغ يعني بلا حد، و0 يعني لا شيء. المهام الكبيرة تقرأ وتدرس صفحات أكثر.',
    jobsInvalid: 'أدخل عددًا صحيحًا من 0 إلى 100000، أو اتركه فارغًا لعدم وجود حد.',
  },
};
