import type { PriceChangeCopy } from '../types/price-change-notice.types';

export const IT_PRICE_CHANGE_COPY: PriceChangeCopy = {
  subject: 'Il prezzo di {plan} cambia',
  body: 'Il tuo piano {plan} termina il {end}. Non ti addebiteremo nulla: niente si rinnova da solo. Per continuare dopo, acquistalo di nuovo: {new} per {term} (oggi {old}), con {credit} di credito ogni mese. Se non vuoi continuare, non fare nulla.',
  actionLabel: 'Vedi i piani',
  terms: { MONTHLY: 'mese', QUARTERLY: '3 mesi', SEMIANNUAL: '6 mesi', YEARLY: 'anno' },
};
