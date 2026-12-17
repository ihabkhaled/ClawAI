import type { DeepResearchPlanTranslation } from '@/types/deep-research-plan-i18n.types';

export const deepResearchPlanFr: DeepResearchPlanTranslation = {
  line: {
    limited: 'Recherches approfondies par mois : {count}',
    limitedWithPrice: 'Recherches approfondies par mois : {count}, puis {price} chacune',
    unlimited: 'Recherche approfondie illimitée',
  },
  admin: {
    jobsPerMonth: 'Recherches approfondies par mois',
    jobSize: 'Taille d’une recherche approfondie',
    sizeStandard: 'Standard',
    sizeLarge: 'Grande',
    help: 'Vide : aucune limite ; 0 : aucune. Les grandes recherches lisent et étudient plus de pages.',
    jobsInvalid: 'Saisissez un nombre entier de 0 à 100000, ou laissez vide pour ne pas plafonner.',
  },
};
