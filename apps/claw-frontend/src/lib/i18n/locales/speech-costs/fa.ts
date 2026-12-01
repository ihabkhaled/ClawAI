import type { SpeechCostsLocaleTranslation } from '@/types/speech-cost-i18n.types';

export const speechCostsFa: SpeechCostsLocaleTranslation = {
  nav: { adminSpeechCosts: 'هزینه‌های گفتار' },
  title: 'هزینه‌های تبدیل گفتار به متن',
  description:
    'آنچه پلتفرم برای تبدیل گفتار به متن پرداخته و از هیچ کاربری دریافت نشده است. صدای Live Intelligence و Highlight Studio در صفحه‌های مدیریت خودشان شمرده می‌شود، مگر وقتی پاسخ هرگز به آن‌ها نرسیده باشد.',
  periodLabel: 'بازه',
  periodDays: '{days} روز اخیر',
  periodNote: 'روزها بر پایهٔ UTC شمرده می‌شوند.',
  loading: 'در حال بارگیری هزینه‌ها…',
  error: 'بارگیری هزینه‌ها ممکن نشد.',
  empty: 'در این بازه هیچ هزینهٔ تبدیل گفتار به متن برای پلتفرم ثبت نشده است.',
  help: 'قطع‌شده، مسدودشده، پاسخِ دریافت‌نشده و سایر خطاها روی هم همهٔ درخواست‌ها را می‌سازند. درخواست برآوردی هرگز پاسخی نداد: هزینهٔ آن بیشترین مقدار ممکن است و در یکی از همان ستون‌ها نیز شمرده می‌شود.',
  totals: {
    cost: 'هزینهٔ پلتفرم',
    calls: 'درخواست‌ها',
    failed: 'سایر خطاها',
    cutOff: 'قطع‌شده',
    blocked: 'مسدودشده',
    undelivered: 'پاسخ دریافت نشد',
    estimated: 'برآوردی',
    estimatedCost: '{cost} از کل مبلغ برآوردی است',
    unknownCalls: 'درخواست‌های بدون هزینهٔ مشخص: {count}',
  },
  tables: {
    byDay: 'بر اساس روز',
    bySource: 'بر اساس منبع',
    byProvider: 'بر اساس ارائه‌دهنده',
    byModel: 'بر اساس مدل',
    day: 'روز',
    source: 'منبع',
    provider: 'ارائه‌دهنده',
    model: 'ارائه‌دهنده و مدل',
  },
  sources: {
    TRANSCRIPTION: 'فایل‌های بارگذاری‌شده و صدای ویدیو',
    TRANSCRIPTION_READ: 'خواندن رسانه',
    LIVE_INTELLIGENCE: 'تحلیل زندهٔ Live Intelligence',
    HIGHLIGHT_STUDIO: 'کلیپ‌های Highlight Studio',
    RESEARCH_MEDIA: 'ضبط‌های پژوهش',
  },
};
