import type { HighlightPlansLocaleTranslation } from '@/types/highlight-plans-i18n.types';
import { fillPluralForms } from '@/utilities/plural-forms.utility';

export const highlightPlansFr: HighlightPlansLocaleTranslation = {
  jobsPerMonth: fillPluralForms({
    one: '{count} traitement de temps forts par mois',
    other: '{count} traitements de temps forts par mois',
  }),
  unlimitedJobsPerMonth: 'Traitements de temps forts illimités par mois',
  pricingLine: '{jobs}, vidéos jusqu’à {duration}',
  marketing: {
    title: 'Les limites de Highlight Studio pour chaque offre',
    intro:
      'Ce que chaque offre permet dans Highlight Studio. Ces chiffres sont lus en direct dans les réglages actuels de ClawAI : ce sont donc toujours ceux qui s’appliquent aujourd’hui.',
    note: 'Chaque chiffre est un plafond, pas une promesse : une vidéo peut contenir moins de moments forts que la limite de clips. Les prix ne figurent pas ici : vous voyez une estimation avant le début de chaque traitement.',
    pricingCta: 'Voir les offres et les prix',
    jobsPerMonth: 'Traitements par mois',
    jobsPerDay: 'Traitements par jour',
    longestVideo: 'Vidéo la plus longue',
    clipsPerJob: 'Clips par traitement',
    outputQuality: 'Qualité du clip jusqu’à',
    unlimited: 'Illimité',
  },
  app: {
    title: 'Vos limites Highlight',
    jobsPerDay: fillPluralForms({
      one: 'Jusqu’à {count} traitement par jour',
      other: 'Jusqu’à {count} traitements par jour',
    }),
    jobsUsed: fillPluralForms({
      one: '{used} traitement sur {count} utilisé ce mois-ci',
      other: '{used} traitements sur {count} utilisés ce mois-ci',
    }),
    jobsUsedUnlimited: fillPluralForms({
      one: '{count} traitement utilisé ce mois-ci, sans limite mensuelle',
      other: '{count} traitements utilisés ce mois-ci, sans limite mensuelle',
    }),
    longestVideo: 'Vidéo la plus longue : {duration}',
    clipsPerJob: fillPluralForms({
      one: 'Jusqu’à {count} clip par traitement',
      other: 'Jusqu’à {count} clips par traitement',
    }),
    comparedToggle: 'Comparer les offres',
    comparedIntro: 'Les limites Highlight de chaque offre. Votre offre est signalée.',
    comparedCaption: 'Limites Highlight par offre',
    columnPlan: 'Offre',
    columnJobs: 'Traitements par mois',
    columnVideo: 'Vidéo la plus longue',
    columnClips: 'Clips par traitement',
    unlimited: 'Illimité',
    yourPlan: 'Votre offre',
    loading: 'Chargement des offres…',
    error: 'La comparaison des offres n’a pas pu être chargée pour le moment.',
    planLink: 'Voir votre offre et les options de mise à niveau',
  },
};
