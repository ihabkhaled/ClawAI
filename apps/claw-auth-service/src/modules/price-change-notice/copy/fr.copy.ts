import type { PriceChangeCopy } from '../types/price-change-notice.types';

export const FR_PRICE_CHANGE_COPY: PriceChangeCopy = {
  subject: 'Le prix de {plan} change',
  body: 'Votre forfait {plan} se termine le {end}. Nous ne vous débiterons pas : rien n’est renouvelé automatiquement. Pour continuer ensuite, achetez-le à nouveau : {new} par {term} (aujourd’hui {old}), avec {credit} de crédit par mois. Si vous ne souhaitez pas continuer, ne faites rien.',
  currencyNote:
    'Si vous payez dans une autre devise, le montant débité est converti au taux de change du jour.',
  actionLabel: 'Voir les forfaits',
  terms: { MONTHLY: 'mois', QUARTERLY: '3 mois', SEMIANNUAL: '6 mois', YEARLY: 'an' },
};
