import type { SpeechCostsLocaleTranslation } from '@/types/speech-cost-i18n.types';

export const speechCostsAr: SpeechCostsLocaleTranslation = {
  nav: { adminSpeechCosts: 'تكاليف الكلام' },
  title: 'تكاليف تحويل الكلام إلى نص',
  description:
    'ما دفعته المنصة مقابل تحويل الكلام إلى نص ولم يُحمَّل على أي مستخدم. يُحتسب صوت Live Intelligence و Highlight Studio في صفحتي الإدارة الخاصتين بهما، إلا إذا لم يصل الرد إليهما.',
  periodLabel: 'الفترة',
  periodDays: 'آخر {days} يومًا',
  periodNote: 'تُحسب الأيام بالتوقيت العالمي المنسق UTC.',
  loading: 'جارٍ تحميل التكاليف…',
  error: 'تعذّر تحميل التكاليف.',
  empty: 'لا توجد تكاليف لتحويل الكلام إلى نص على المنصة في هذه الفترة.',
  help: 'مجموع المقطوعة والمحظورة وما لم يصل ردّها والإخفاقات الأخرى يساوي كل الطلبات. الطلب المُقدَّر لم يصل منه رد: تكلفته هي أقصى ما يمكن أن تكون، ويُحتسب أيضًا في أحد تلك الأعمدة.',
  totals: {
    cost: 'تكلفة المنصة',
    calls: 'الطلبات',
    failed: 'إخفاقات أخرى',
    cutOff: 'مقطوعة',
    blocked: 'محظورة',
    undelivered: 'لم يصل الرد',
    estimated: 'مُقدَّرة',
    estimatedCost: '{cost} من الإجمالي مُقدَّر',
    unknownCalls: 'طلبات بتكلفة غير معروفة: {count}',
  },
  tables: {
    byDay: 'حسب اليوم',
    bySource: 'حسب المصدر',
    byProvider: 'حسب المزوّد',
    byModel: 'حسب النموذج',
    day: 'اليوم',
    source: 'المصدر',
    provider: 'المزوّد',
    model: 'المزوّد والنموذج',
  },
  sources: {
    TRANSCRIPTION: 'الملفات المرفوعة وصوت الفيديو',
    TRANSCRIPTION_READ: 'قراءة الوسائط',
    LIVE_INTELLIGENCE: 'Live Intelligence',
    HIGHLIGHT_STUDIO: 'Highlight Studio',
    RESEARCH_MEDIA: 'تسجيلات البحث',
  },
};
