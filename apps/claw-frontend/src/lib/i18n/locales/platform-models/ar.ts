import type { PlatformModelsTranslation } from '@/types/platform-models-i18n.types';

export const platformModelsAr: PlatformModelsTranslation = {
  position: 'النموذج {position}',
  placeholder: 'اختر نموذجًا',
  unavailableGroup: 'محفوظ وغير متاح الآن',
  unavailableTag: 'غير متاح',
  unavailableNote: 'هذا النموذج المحفوظ غير متاح الآن. يبقى محفوظًا حتى تختار نموذجًا آخر.',
  catalogUnknown: 'تعذر تحميل قائمة النماذج. تبقى النماذج المحفوظة كما هي.',
  visionHint:
    'فقط النماذج التي تقرأ الصور لدى المزودين الذين تستطيع المنصة استدعاءهم. صيغة الطلب تتبع المزود.',
  textHint:
    'فقط النماذج النصية لدى المزودين الذين تستطيع المنصة استدعاءهم. صيغة الطلب تتبع المزود.',
  errors: {
    styleMismatch: 'أحد النماذج المحفوظة لا يطابق مزوده. اختره من القائمة من جديد.',
    unknownModel: 'أحد النماذج المختارة غير متاح الآن. اختر نموذجًا آخر من القائمة.',
    notVision: 'أحد النماذج المختارة لفحص الصور لا يقرأ الصور. اختر نموذجًا آخر.',
    catalogUnavailable:
      'تعذر التحقق من قائمة النماذج، لذلك لم يُحفظ النموذج الجديد. حاول بعد قليل. يمكن حفظ التغييرات التي تُبقي النماذج المحفوظة.',
  },
};
