import type { PriceChangeCopy } from '../types/price-change-notice.types';

export const DE_PRICE_CHANGE_COPY: PriceChangeCopy = {
  subject: 'Der Preis für {plan} ändert sich',
  body: 'Ihr Tarif {plan} endet am {end}. Wir buchen nichts ab: nichts verlängert sich von selbst. Um danach weiterzumachen, kaufen Sie ihn erneut: {new} pro {term} (heute {old}), mit {credit} Guthaben pro Monat. Wenn Sie nicht weitermachen möchten, tun Sie nichts.',
  currencyNote:
    'Wenn Sie in einer anderen Währung bezahlen, wird der zum Tageskurs umgerechnete Betrag abgebucht.',
  actionLabel: 'Tarife ansehen',
  terms: { MONTHLY: 'Monat', QUARTERLY: '3 Monate', SEMIANNUAL: '6 Monate', YEARLY: 'Jahr' },
};
