import type { ResearchGovernanceLocaleTranslation } from '@/types/research-governance-i18n.types';

export const researchGovernanceFr: ResearchGovernanceLocaleTranslation = {
  title: 'Budgets de recherche',
  description:
    'Jusqu’où la recherche peut aller, ce que chaque forfait peut dépenser, ce qu’elle a coûté et l’état des fournisseurs de recherche.',
  loadFailed: 'Impossible de charger les réglages de recherche.',
  saved: 'Enregistré.',
  saving: 'Enregistrement…',
  saveSettings: 'Enregistrer profondeur et prix',
  levelName: 'Niveau {level}',
  errors: {
    invalid:
      'Vérifiez les nombres. Un niveau plus profond ne peut pas avoir moins de requêtes ou de pages que le précédent.',
    saveFailed: 'La modification n’a pas été enregistrée. Réessayez.',
  },
  depth: {
    title: 'Niveaux de profondeur',
    description:
      'Ce qu’une exécution de recherche peut faire à chaque niveau. Les niveaux 4 et 5 sont les niveaux approfondis : chacune compte dans les exécutions approfondies mensuelles du forfait.',
    level5: 'Autoriser le niveau 5',
    level5Hint:
      'Désactivé par défaut. Tant qu’il est désactivé, le niveau 5 s’exécute comme le niveau 4 pour tous, administrateurs compris.',
    speech: 'Transcrire les fichiers audio et vidéo liés',
    speechHint:
      'Quand un utilisateur partage le lien d’un fichier audio ou vidéo, la recherche peut le lire par reconnaissance vocale. C’est vous qui payez ; l’utilisateur n’est pas facturé. Limites : 10 minutes et 20 Mo par fichier, 0,15 $ par fichier et 1 $ par jour pour tous, ainsi que les minutes du forfait ci-dessus.',
    platformContent: 'Lire les pages publiques des plateformes connues',
    platformContentHint:
      "Lorsqu'un utilisateur lie une page publique d'une plateforme prise en charge, ou que la recherche en trouve une, elle est lue par l'adaptateur propre à la plateforme. Désactivé : ces pages sont lues comme n'importe quelle autre page.",
    fallback: 'Niveau maximal d’un forfait sans limites propres',
    queries: 'Requêtes',
    pages: 'Pages lues',
    reset: 'Rétablir les niveaux d’origine',
  },
  prices: {
    title: 'Prix estimés',
    description:
      'Votre estimation du coût d’un appel, en dollars américains. Les coûts et les budgets utilisent ces valeurs ; ce ne sont pas des factures des fournisseurs. Vide signifie gratuit.',
    search: 'Appel de recherche {provider} (USD)',
    platform: 'Appel d’une API de plateforme (USD)',
    fetch: 'Récupération d’une page (USD)',
    extract: 'Extraction d’une page (USD)',
    claimCheckDailyCap:
      'Modèle de comparaison des sources : limite quotidienne de la plateforme (USD, 0 = désactivé)',
  },
  plans: {
    title: 'Limites par forfait',
    description:
      'Niveau maximal, exécutions approfondies par utilisateur et par mois, et un budget mensuel facultatif par utilisateur. Une fois le budget dépensé, l’utilisateur n’a plus que des recherches rapides jusqu’au mois suivant. Un message avec recherche peut utiliser une exécution par tour.',
    maxDepth: 'Niveau maximal',
    deepRuns: 'Exécutions approfondies par mois',
    mediaMinutes: 'Minutes de médias liés par mois',
    budget: 'Budget mensuel (USD, vide = aucun)',
    remove: 'Retirer les limites de {plan}',
    add: 'Ajouter un forfait',
    empty: 'Aucun forfait n’a encore de limites propres.',
    needsPlanAccess: 'Ajouter un forfait demande le droit de gérer les forfaits.',
  },
  costs: {
    title: 'Coût de la recherche',
    description:
      'Les appels qui ont abouti et leur coût estimé. Les mois et les jours sont comptés en UTC.',
    byUser: 'Par utilisateur',
    byThread: 'Par Thread',
    window: 'Période',
    lastDays: 'Jours : {days}',
    loadFailed: 'Impossible de charger le coût de la recherche.',
    empty: 'Aucune recherche sur cette période.',
    noPrices:
      'Aucun prix n’est défini : toute estimation vaut zéro. Les nombres d’appels restent exacts.',
    totals:
      'Exécutions : {runs} · Approfondies : {deepRuns} · Appels de recherche : {searches} · Pages lues : {pages} · Coût estimé : {estimate}',
    owner: 'Utilisateur {user}',
    jobRef: 'Tâche de fond {ref}',
    col: {
      user: 'Utilisateur',
      thread: 'Thread ou tâche',
      runs: 'Exécutions',
      deepRuns: 'Approfondies',
      searches: 'Appels de recherche',
      pages: 'Pages lues',
      estimate: 'Coût estimé',
    },
  },
  health: {
    title: 'État des fournisseurs de recherche',
    description:
      'Compteurs depuis le dernier démarrage du service de recherche. L’historique est dans le tableau de bord recherche de Grafana.',
    refresh: 'Actualiser',
    loadFailed: 'Impossible de charger l’état des fournisseurs.',
    empty: 'Aucun fournisseur de recherche n’est configuré.',
    breakerOpen: 'En pause après des échecs',
    on: 'Activé',
    off: 'Désactivé',
    noCalls: 'Aucun appel',
    col: {
      name: 'Fournisseur',
      state: 'État',
      ok: 'Réussis',
      failed: 'En échec',
      timeout: 'Délai dépassé',
      skipped: 'Ignorés',
      failureRate: 'Taux d’échec',
    },
  },
};
