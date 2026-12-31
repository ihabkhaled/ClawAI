import type { PlanAffordabilityTranslation } from '@/types/plan-affordability-i18n.types';

export const planAffordabilityFr: PlanAffordabilityTranslation = {
  title: 'Les modèles que chaque offre peut se permettre',
  description:
    'Une offre ne montre un modèle que si son crédit mensuel de modèles en achète assez de tokens. L’offre la plus chère montre tous les modèles. Vos exceptions priment. Le crédit acheté et non dépensé par un utilisateur compte aussi pour lui.',
  link: 'Modèles abordables',
  ruleOff:
    'La règle est désactivée : aucune offre ne perd de modèle pour l’instant. Activez-la dans les réglages.',
  ruleOn: 'La règle est activée. Ces modèles sont masqués maintenant.',
  tokensLabel: 'Tokens que le crédit doit acheter',
  inputShareLabel: 'Part des entrées dans le prix combiné (%)',
  periodLabel: 'Période (jours)',
  invalidTokens: 'Saisissez un nombre entier de 1 à 1 000 000 000.',
  invalidInputShare: 'Saisissez une part de 0 à 100.',
  invalidPeriod: 'Saisissez un nombre entier de jours de 1 à 366.',
  preview: 'Aperçu',
  settingsLink: 'Ouvrir les réglages',
  pricesUnavailable:
    'La liste des prix est illisible, les modèles masqués ne peuvent donc pas être listés. Tant que la règle est active et que les prix manquent, les offres avec une limite d’argent n’ont aucun modèle.',
  topPlan: 'Offre la plus chère : montre tous les modèles.',
  budget: 'Crédit de modèles par mois : {amount}',
  noLimit: 'Aucune limite d’argent : montre tous les modèles.',
  hiddenTitle: 'Modèles masqués ({count})',
  noneHidden: 'Aucun modèle n’est masqué.',
  buys: 'achète {tokens} sur {needed} tokens',
  hiddenByAdmin: 'masqué par vous',
  alwaysShow: 'Toujours afficher',
  alwaysHide: 'Toujours masquer un modèle',
  overridesTitle: 'Vos exceptions',
  remove: 'Retirer',
  automatic: 'Automatique',
  show: 'Toujours afficher',
  hide: 'Toujours masquer',
  saved: 'Enregistré',
  error: 'Une erreur est survenue',
  loading: 'Chargement…',
};
