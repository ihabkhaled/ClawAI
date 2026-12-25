import type { PriceChangeCopy } from '../types/price-change-notice.types';

export const AR_PRICE_CHANGE_COPY: PriceChangeCopy = {
  subject: 'سيتغير سعر خطة {plan}',
  body: 'تنتهي خطتك {plan} في {end}. لن نحصّل منك شيئًا: لا شيء يتجدد تلقائيًا. للاستمرار بعد هذا التاريخ اشترِها مرة أخرى: {new} لكل {term} (اليوم {old}) مع رصيد {credit} كل شهر. وإن لم ترغب في الاستمرار فلا تفعل شيئًا.',
  currencyNote: 'إذا دفعت بعملة أخرى، فسيُخصم منك المبلغ المحوَّل بسعر الصرف في ذلك اليوم.',
  actionLabel: 'عرض الخطط',
  terms: { MONTHLY: 'شهر', QUARTERLY: '3 أشهر', SEMIANNUAL: '6 أشهر', YEARLY: 'سنة' },
};
