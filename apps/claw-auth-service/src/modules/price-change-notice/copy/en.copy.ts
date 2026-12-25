import type { PriceChangeCopy } from '../types/price-change-notice.types';

export const EN_PRICE_CHANGE_COPY: PriceChangeCopy = {
  subject: 'Your {plan} price changes',
  body: 'Your {plan} plan ends on {end}. We will not charge you: nothing renews by itself. To continue after that date, buy it again: {new} per {term} (today {old}), with {credit} of credit each month. If you do not want to continue, do nothing.',
  currencyNote:
    'If you pay in another currency, you are charged the converted amount at the exchange rate of that day.',
  actionLabel: 'See plans',
  terms: { MONTHLY: 'month', QUARTERLY: '3 months', SEMIANNUAL: '6 months', YEARLY: 'year' },
};
