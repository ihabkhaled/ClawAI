import type { HighlightPlansLocaleTranslation } from '@/types/highlight-plans-i18n.types';
import { fillPluralForms } from '@/utilities/plural-forms.utility';

export const highlightPlansFa: HighlightPlansLocaleTranslation = {
  jobsPerMonth: fillPluralForms({
    one: '{count} کار برگزیده در ماه',
    other: '{count} کار برگزیده در ماه',
  }),
  unlimitedJobsPerMonth: 'کارهای برگزیدهٔ نامحدود در ماه',
  pricingLine: '{jobs}، ویدیوهای تا {duration}',
  marketing: {
    title: 'محدودیت‌های Highlight Studio در هر طرح',
    intro:
      'آنچه هر طرح در Highlight Studio می‌تواند. این عددها زنده از تنظیمات فعلی ClawAI خوانده می‌شوند، پس همیشه همان‌هایی هستند که امروز اعمال می‌شوند.',
    note: 'هر عدد یک سقف است، نه یک قول: ممکن است ویدیو لحظه‌های قوی کمتری از سقف کلیپ‌ها داشته باشد. قیمت‌ها اینجا نیست: پیش از شروع هر کار یک برآورد می‌بینید.',
    pricingCta: 'دیدن طرح‌ها و قیمت‌ها',
    jobsPerMonth: 'کار در ماه',
    jobsPerDay: 'کار در روز',
    longestVideo: 'طولانی‌ترین ویدیو',
    clipsPerJob: 'کلیپ در هر کار',
    outputQuality: 'کیفیت کلیپ تا',
    unlimited: 'نامحدود',
  },
  app: {
    title: 'محدودیت‌های برگزیده‌ها در طرح شما',
    jobsUsed: fillPluralForms({
      one: '{used} از {count} کار برگزیده در این ماه استفاده شده',
      other: '{used} از {count} کار برگزیده در این ماه استفاده شده',
    }),
    jobsUsedUnlimited: fillPluralForms({
      one: '{count} کار برگزیده در این ماه استفاده شده، بدون سقف ماهانه',
      other: '{count} کار برگزیده در این ماه استفاده شده، بدون سقف ماهانه',
    }),
    longestVideo: 'طولانی‌ترین ویدیو: {duration}',
    clipsPerJob: fillPluralForms({
      one: 'تا {count} کلیپ در هر کار',
      other: 'تا {count} کلیپ در هر کار',
    }),
    jobsPerDay: fillPluralForms({
      one: 'تا {count} کار در روز',
      other: 'تا {count} کار در روز',
    }),
    comparedToggle: 'مقایسهٔ طرح‌ها',
    comparedIntro: 'محدودیت‌های برگزیده‌ها در هر طرح. طرح شما مشخص شده است.',
    comparedCaption: 'محدودیت‌های برگزیده‌ها به تفکیک طرح',
    columnPlan: 'طرح',
    columnJobs: 'کار در ماه',
    columnVideo: 'طولانی‌ترین ویدیو',
    columnClips: 'کلیپ در هر کار',
    unlimited: 'نامحدود',
    yourPlan: 'طرح شما',
    loading: 'در حال بارگذاری طرح‌ها…',
    error: 'اکنون مقایسهٔ طرح‌ها بارگذاری نشد.',
    planLink: 'دیدن طرح شما و گزینه‌های ارتقا',
  },
};
