import type { DeepResearchPlanTranslation } from '@/types/deep-research-plan-i18n.types';

export const deepResearchPlanAr: DeepResearchPlanTranslation = {
  line: {
    limited: 'مهام البحث المعمّق في الشهر: {count}',
    limitedWithPrice: 'مهام البحث المعمّق في الشهر: {count}، ثم {price} لكل مهمة',
    perJobCap: 'حتى {amount} من البحث لكل مهمة',
    unlimited: 'بحث معمّق غير محدود',
  },
  admin: {
    jobsPerMonth: 'مهام البحث المعمّق في الشهر',
    maxCostPerJob: 'ميزانية البحث لكل مهمة (دولار)',
    maxCostHelp:
      'أقصى ما قد تنفقه مهمة مشمولة واحدة بالدولار الأمريكي. تتوقف المهمة عندها وتكتب تقريرها. الفارغ يعني القيمة الافتراضية للمنصة.',
    maxCostInvalid: 'أدخل مبلغًا من 0.10 إلى 50 دولارًا، أو اتركه فارغًا.',
    jobSize: 'حجم مهمة البحث المعمّق',
    sizeStandard: 'قياسي',
    sizeLarge: 'كبير',
    help: 'الفارغ يعني بلا حد، و0 يعني لا شيء. المهام الكبيرة تقرأ وتدرس صفحات أكثر.',
    jobsInvalid: 'أدخل عددًا صحيحًا من 0 إلى 100000، أو اتركه فارغًا لعدم وجود حد.',
    priceLabel: 'سعر المهمة بعد استنفاد العدد الشهري (دولار)',
    pricePlaceholder: 'مثل السعر العام',
    priceHelp:
      'اتركه فارغًا لاستخدام السعر العام من الإعدادات. السعر هنا يخص هذه الخطة فقط، ويراه المستخدم قبل أن يوافق.',
    priceInvalid: 'أدخل سعرًا من 0.10 إلى 50، أو اتركه فارغًا لاستخدام السعر العام.',
    sizeMeans:
      'يسمح هذا الحجم اليوم بما يصل إلى {searches} عملية بحث و{pages} صفحة و{minutes} دقيقة لكل مهمة.',
    sizeMeansUnknown: 'ما يسمح به كل حجم يُضبط في الإعدادات، البحث (حدود حجم المهمة).',
  },
};
