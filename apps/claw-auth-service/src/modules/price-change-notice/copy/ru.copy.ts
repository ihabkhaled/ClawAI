import type { PriceChangeCopy } from '../types/price-change-notice.types';

export const RU_PRICE_CHANGE_COPY: PriceChangeCopy = {
  subject: 'Меняется цена тарифа {plan}',
  body: 'Ваш тариф {plan} заканчивается {end}. Мы ничего не спишем: ничего не продлевается само. Чтобы продолжить после этой даты, купите его снова: {new} за {term} (сейчас {old}), кредит {credit} каждый месяц. Если продолжать не хотите, ничего не делайте.',
  currencyNote:
    'При оплате в другой валюте списывается сумма, пересчитанная по курсу на этот день.',
  actionLabel: 'Посмотреть тарифы',
  terms: { MONTHLY: 'месяц', QUARTERLY: '3 месяца', SEMIANNUAL: '6 месяцев', YEARLY: 'год' },
};
