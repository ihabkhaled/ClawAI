import type { PriceChangeCopy } from '../types/price-change-notice.types';

export const ES_PRICE_CHANGE_COPY: PriceChangeCopy = {
  subject: 'Cambia el precio de {plan}',
  body: 'Tu plan {plan} termina el {end}. No te cobraremos: nada se renueva solo. Para seguir después, vuelve a comprarlo: {new} por {term} (hoy {old}), con {credit} de crédito cada mes. Si no quieres seguir, no hagas nada.',
  currencyNote:
    'Si pagas en otra moneda, se te cobra el importe convertido al tipo de cambio de ese día.',
  actionLabel: 'Ver planes',
  terms: { MONTHLY: 'mes', QUARTERLY: '3 meses', SEMIANNUAL: '6 meses', YEARLY: 'año' },
};
