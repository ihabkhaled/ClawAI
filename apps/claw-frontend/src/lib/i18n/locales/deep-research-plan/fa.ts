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
    priceLabel: 'قیمت یک کار پس از پایان سهمیهٔ ماهانه (دلار)',
    pricePlaceholder: 'مانند قیمت سراسری',
    priceHelp:
      'برای استفاده از قیمت سراسری در تنظیمات، خالی بگذارید. قیمتی که اینجا بگذارید فقط برای همین طرح است و کاربر پیش از موافقت آن را می‌بیند.',
    priceInvalid: 'قیمتی از 0.10 تا 50 وارد کنید یا برای قیمت سراسری خالی بگذارید.',
    sizeMeans:
      'این اندازه امروز تا {searches} جستجو، {pages} صفحه و {minutes} دقیقه برای هر کار اجازه می‌دهد.',
    sizeMeansUnknown:
      'آنچه هر اندازه اجازه می‌دهد در تنظیمات، پژوهش (محدودیت‌های اندازهٔ کار) تعیین می‌شود.',
  },
};
