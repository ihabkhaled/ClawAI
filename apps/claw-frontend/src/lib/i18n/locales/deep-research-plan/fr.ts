import type { DeepResearchPlanTranslation } from '@/types/deep-research-plan-i18n.types';

export const deepResearchPlanFr: DeepResearchPlanTranslation = {
  line: {
    limited: 'Tâches de recherche approfondie par mois : {count}',
    limitedWithPrice: 'Tâches de recherche approfondie par mois : {count}, puis {price} chacune',
    perJobCap: "Jusqu'à {amount} de recherche par tâche",
    unlimited: 'Recherche approfondie illimitée',
  },
  admin: {
    jobsPerMonth: 'Tâches de recherche approfondie par mois',
    maxCostPerJob: 'Budget de recherche par tâche (USD)',
    maxCostHelp:
      "Le maximum qu'une tâche incluse peut dépenser, en dollars US. La tâche s'arrête là et écrit quand même son rapport. Vide : valeur par défaut de la plateforme.",
    maxCostInvalid: 'Saisissez un montant de 0,10 à 50 dollars ou laissez vide.',
    jobSize: 'Taille d’une tâche de recherche approfondie',
    sizeStandard: 'Standard',
    sizeLarge: 'Grande',
    help: 'Vide : aucune limite ; 0 : aucune. Les grandes tâches lisent et étudient plus de pages.',
    jobsInvalid: 'Saisissez un nombre entier de 0 à 100000, ou laissez vide pour ne pas plafonner.',
    priceLabel: 'Prix d’une tâche au-delà du quota mensuel (USD)',
    pricePlaceholder: 'Identique au prix global',
    priceHelp:
      'Laissez vide pour utiliser le prix global des Réglages. Un prix saisi ici ne vaut que pour ce forfait, et l’utilisateur le voit avant d’accepter.',
    priceInvalid: 'Saisissez un prix de 0,10 à 50, ou laissez vide pour le prix global.',
    sizeMeans:
      'Aujourd’hui, cette taille autorise jusqu’à {searches} recherches, {pages} pages et {minutes} minutes par tâche.',
    sizeMeansUnknown:
      'Ce que chaque taille autorise se règle dans Réglages, Recherche (limites de taille des tâches).',
  },
};
