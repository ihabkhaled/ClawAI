import type { PriceChangeCopy } from '../types/price-change-notice.types';

export const PT_PRICE_CHANGE_COPY: PriceChangeCopy = {
  subject: 'O preço do {plan} vai mudar',
  body: 'Seu plano {plan} termina em {end}. Não vamos cobrar você: nada se renova sozinho. Para continuar depois, compre novamente: {new} por {term} (hoje {old}), com {credit} de crédito por mês. Se não quiser continuar, não faça nada.',
  currencyNote:
    'Se você pagar em outra moeda, o valor cobrado é o convertido pela taxa de câmbio do dia.',
  actionLabel: 'Ver planos',
  terms: { MONTHLY: 'mês', QUARTERLY: '3 meses', SEMIANNUAL: '6 meses', YEARLY: 'ano' },
};
