import type { DeepResearchPlanTranslation } from '@/types/deep-research-plan-i18n.types';

export const deepResearchPlanFr: DeepResearchPlanTranslation = {
  line: {
    limited: 'Tâches de recherche approfondie par mois : {count}',
    limitedWithPrice: 'Tâches de recherche approfondie par mois : {count}, puis {price} chacune',
    unlimited: 'Recherche approfondie illimitée',
  },
  admin: {
    jobsPerMonth: 'Tâches de recherche approfondie par mois',
    jobSize: 'Taille d’une tâche de recherche approfondie',
    sizeStandard: 'Standard',
    sizeLarge: 'Grande',
    help: 'Vide : aucune limite ; 0 : aucune. Les grandes tâches lisent et étudient plus de pages.',
    jobsInvalid: 'Saisissez un nombre entier de 0 à 100000, ou laissez vide pour ne pas plafonner.',
  },
};
