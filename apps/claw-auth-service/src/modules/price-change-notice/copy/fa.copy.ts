import type { PriceChangeCopy } from '../types/price-change-notice.types';

export const FA_PRICE_CHANGE_COPY: PriceChangeCopy = {
  subject: 'قیمت طرح {plan} تغییر می‌کند',
  body: 'طرح {plan} شما در {end} پایان می‌یابد. ما هزینه‌ای برداشت نمی‌کنیم: هیچ چیز خودکار تمدید نمی‌شود. برای ادامه پس از آن دوباره بخرید: {new} برای هر {term} (امروز {old}) با {credit} اعتبار در ماه. اگر نمی‌خواهید ادامه دهید، کاری لازم نیست.',
  currencyNote:
    'اگر با ارز دیگری پرداخت کنید، مبلغ تبدیل‌شده با نرخ همان روز از شما دریافت می‌شود.',
  actionLabel: 'مشاهدهٔ طرح‌ها',
  terms: { MONTHLY: 'ماه', QUARTERLY: '۳ ماه', SEMIANNUAL: '۶ ماه', YEARLY: 'سال' },
};
