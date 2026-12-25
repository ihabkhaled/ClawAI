import type { PriceChangeCopy } from '../types/price-change-notice.types';

export const ZH_PRICE_CHANGE_COPY: PriceChangeCopy = {
  subject: '{plan} 套餐价格调整',
  body: '您的 {plan} 套餐将于 {end} 到期。我们不会扣款：套餐不会自动续订。如需继续使用，请重新购买：每{term} {new}（目前 {old}），每月额度 {credit}。如不想继续，无需任何操作。',
  currencyNote: '如使用其他货币支付，将按当日汇率换算后的金额扣款。',
  actionLabel: '查看套餐',
  terms: { MONTHLY: '月', QUARTERLY: '3个月', SEMIANNUAL: '6个月', YEARLY: '年' },
};
