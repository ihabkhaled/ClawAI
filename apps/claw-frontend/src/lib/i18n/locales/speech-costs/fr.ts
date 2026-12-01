import type { SpeechCostsLocaleTranslation } from '@/types/speech-cost-i18n.types';

export const speechCostsFr: SpeechCostsLocaleTranslation = {
  nav: { adminSpeechCosts: 'Coûts vocaux' },
  title: 'Coûts de la transcription vocale',
  description:
    "Ce que la plateforme a payé pour la transcription vocale sans le facturer à un utilisateur. L'audio de Live Intelligence et de Highlight Studio est compté sur leurs propres pages d'administration, sauf si la réponse ne leur est jamais parvenue.",
  periodLabel: 'Période',
  periodDays: '{days} derniers jours',
  periodNote: 'Les jours sont comptés en UTC.',
  loading: 'Chargement des coûts…',
  error: 'Impossible de charger les coûts.',
  empty: 'Aucun coût de transcription pour la plateforme sur cette période.',
  help: "Les appels coupés, bloqués, sans réponse reçue et les autres échecs forment la totalité des appels. Un appel estimé n'a jamais répondu : son coût est le maximum possible, et il compte aussi dans l'une de ces colonnes.",
  totals: {
    cost: 'Coût plateforme',
    calls: 'Appels',
    failed: 'Autres échecs',
    cutOff: 'Coupés',
    blocked: 'Bloqués',
    undelivered: 'Réponse jamais reçue',
    estimated: 'Estimés',
    estimatedCost: '{cost} du total est estimé',
    unknownCalls: 'Appels sans coût connu : {count}',
  },
  tables: {
    byDay: 'Par jour',
    bySource: 'Par origine',
    byProvider: 'Par fournisseur',
    byModel: 'Par modèle',
    day: 'Jour',
    source: 'Origine',
    provider: 'Fournisseur',
    model: 'Fournisseur et modèle',
  },
  sources: {
    TRANSCRIPTION: 'Fichiers importés et audio des vidéos',
    TRANSCRIPTION_READ: 'Lectures de médias',
    LIVE_INTELLIGENCE: 'Live Intelligence',
    HIGHLIGHT_STUDIO: 'Highlight Studio',
    RESEARCH_MEDIA: 'Enregistrements de recherche',
  },
};
