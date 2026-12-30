import type { PlanAffordabilityTranslation } from '@/types/plan-affordability-i18n.types';

export const planAffordabilityAr: PlanAffordabilityTranslation = {
  title: 'النماذج التي تقدر كل خطة على تحمّلها',
  description:
    'لا تعرض الخطة نموذجًا إلا إذا كان رصيدها الشهري للنماذج يشتري ما يكفي من رموزه. أعلى الخطط سعرًا تعرض كل النماذج. وتغليباتك لها الأولوية. الرصيد الذي اشتراه المستخدم ولم ينفقه يُحتسب له أيضًا.',
  link: 'النماذج المتاحة حسب القدرة',
  ruleOff: 'القاعدة متوقفة: لا تفقد أي خطة نموذجًا الآن. فعّلها من الإعدادات.',
  ruleOn: 'القاعدة مفعّلة. هذه النماذج مخفية الآن.',
  tokensLabel: 'عدد الرموز التي يجب أن يشتريها الرصيد',
  inputShareLabel: 'حصة المدخلات من السعر الممزوج (%)',
  periodLabel: 'المدة (بالأيام)',
  preview: 'معاينة',
  settingsLink: 'فتح الإعدادات',
  pricesUnavailable:
    'تعذرت قراءة قائمة الأسعار، لذا لا يمكن عرض النماذج المخفية. ما دامت القاعدة مفعّلة والأسعار غير مقروءة، لا تحصل الخطط ذات الحد المالي على أي نموذج.',
  topPlan: 'أعلى الخطط سعرًا: تعرض كل النماذج.',
  budget: 'رصيد النماذج شهريًا: {amount}',
  noLimit: 'لا حد مالي: تعرض كل النماذج.',
  hiddenTitle: 'النماذج المخفية ({count})',
  noneHidden: 'لا يوجد نموذج مخفي.',
  buys: 'يشتري {tokens} من {needed} رمز',
  hiddenByAdmin: 'أخفيته أنت',
  alwaysShow: 'إظهار دائمًا',
  alwaysHide: 'إخفاء نموذج دائمًا',
  overridesTitle: 'تغليباتك',
  remove: 'إزالة',
  automatic: 'تلقائي',
  show: 'إظهار دائمًا',
  hide: 'إخفاء دائمًا',
  saved: 'تم الحفظ',
  error: 'حدث خطأ ما',
  loading: 'جارٍ التحميل…',
};
