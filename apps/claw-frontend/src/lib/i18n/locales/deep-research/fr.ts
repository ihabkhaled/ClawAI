import type { DeepResearchLocaleTranslation } from '@/types/deep-research-i18n.types';

export const deepResearchFr: DeepResearchLocaleTranslation = {
  title: 'Recherche approfondie',
  description:
    'Une longue tâche de recherche en arrière-plan : beaucoup de recherches, beaucoup de pages, un seul ensemble de sources.',
  composerLink: 'Recherche approfondie (en arrière-plan)',
  form: {
    title: 'Lancer une tâche',
    topic: 'Que faut-il rechercher ?',
    topicPlaceholder:
      'Par exemple : comment le lithium est récupéré des batteries de voiture usagées',
    questions: 'Sous-questions (facultatif)',
    questionsHint: 'Une par ligne, 20 au maximum.',
    maxQueries: 'Recherches (jusqu’à {max})',
    consent:
      'Je comprends que cette tâche utilise mon quota de recherches web et de lecture de pages.',
    start: 'Lancer la recherche',
    starting: 'Démarrage…',
  },
  cost: {
    who: 'ClawAI paie les moteurs de recherche et aucun argent ne vous est facturé. Les recherches et lectures de pages de la tâche sont décomptées du quota de votre offre, comme la recherche dans le chat. Une recherche peut compter plusieurs fois.',
    limits:
      'Cette tâche peut lancer jusqu’à {queries} recherches, ouvrir jusqu’à {pages} pages et durer jusqu’à {minutes} minutes.',
    estimate: 'Coût estimé pour la plateforme : au plus {amount}.',
    noPrices: 'Aucun prix unitaire n’est défini, aucune estimation n’est donc affichée.',
    usedThisMonth: 'Tâches ce mois-ci : {used} sur {monthly}.',
  },
  jobs: {
    title: 'Vos tâches',
    emptyTitle: 'Aucune tâche pour l’instant',
    emptyDescription:
      'Les tâches que vous lancez apparaissent ici. Les résultats sont conservés 30 jours.',
  },
  status: {
    queued: 'En attente',
    running: 'En cours',
    completed: 'Terminée',
    cancelled: 'Annulée',
    failed: 'Échouée',
  },
  stop: {
    queryCap: 'Arrêtée à la limite de recherches.',
    timeCap: 'Arrêtée à la limite de temps.',
    costCap: 'Arrêtée à la limite de dépense.',
    saturated: 'Arrêtée car les nouvelles recherches ne trouvaient plus rien de neuf.',
    noNewQueries: 'Arrêtée faute de nouvelles recherches à essayer.',
    providersUnavailable: 'Arrêtée car les moteurs de recherche ne répondaient plus.',
    noSearchProvider:
      'Aucun moteur de recherche n’est disponible pour la recherche en arrière-plan.',
    allowanceUsed: 'Arrêtée car votre quota de recherches ou de lecture de pages est épuisé.',
    cancelledByUser: 'Vous l’avez annulée.',
    featureOff: 'La recherche en arrière-plan a été désactivée.',
    planChanged: 'Votre offre ne permet plus la recherche en arrière-plan.',
    tooManyRestarts: 'Elle a été interrompue trop de fois.',
    internalError: 'Arrêtée à cause d’une erreur interne.',
  },
  refusal: {
    switchedOff: 'La recherche en arrière-plan est désactivée.',
    notOnPlan: 'Votre offre n’inclut pas la recherche en arrière-plan.',
    planUnreadable: 'Votre offre n’a pas pu être vérifiée. Réessayez dans un instant.',
    alreadyRunning: 'Une tâche est déjà en cours. Attendez-la ou annulez-la.',
    queueFull: 'Trop de tâches attendent en ce moment. Réessayez plus tard.',
    dailyLimit: 'La plateforme a atteint sa limite du jour. Réessayez demain.',
    tooManyStarts: 'Vous avez lancé trop de tâches aujourd’hui. Réessayez demain.',
    monthlyUsed: 'Vous avez utilisé les tâches de ce mois-ci.',
    platformBudget:
      'Le budget mensuel de la plateforme pour la recherche en arrière-plan est épuisé.',
    userBudget: 'Votre budget de recherche de ce mois est épuisé.',
  },
  progress: {
    label: 'Recherches effectuées',
    searches: 'Recherches : {used} sur {max}',
    pages: 'Pages lues : {read} (limite {max})',
    sources: 'Sources trouvées : {count}',
    failed: 'Recherches échouées : {count}',
    waiting: 'En attente des moteurs de recherche jusqu’à {time}.',
  },
  actions: {
    view: 'Voir le résultat',
    cancel: 'Annuler la tâche',
    cancelling: 'Annulation…',
    useInChat: 'Utiliser dans un nouveau chat',
    openingChat: 'Ouverture du chat…',
  },
  result: {
    title: 'Sources',
    chatHint:
      'Un nouveau chat garde ces sources en mémoire pendant 24 heures. Activez-y la recherche web : chaque tour de recherche peut en utiliser jusqu’à 3 qui correspondent à votre question et réutilise les pages déjà lues.',
  },
  report: {
    title: 'Rapport',
    note: 'Rédigé par une IA à partir des sources ci-dessous. Vérifiez-y tout point important.',
    writing: 'Rédaction du rapport…',
    unavailable: 'Le rapport n’a pas pu être rédigé. Les sources sont ci-dessous.',
    sources: 'Sources utilisées dans le rapport',
  },
  errors: {
    start: 'Impossible de lancer la tâche. Réessayez.',
    cancel: 'Impossible d’annuler la tâche. Réessayez.',
    attach: 'Impossible d’ouvrir un chat avec ces sources. Réessayez.',
    load: 'Impossible de charger la recherche en arrière-plan.',
  },
  admin: {
    title: 'Recherche en arrière-plan',
    description:
      'De longues tâches de recherche lancées par les utilisateurs eux-mêmes. Désactivées pour toutes les offres tant que vous n’ajoutez pas une offre avec au moins une tâche par mois. L’offre Free ne peut jamais en avoir. La plateforme paie les moteurs ; chaque recherche compte aussi dans le quota de l’utilisateur.',
    usage:
      'En cours : {active}. En attente : {queued}. Lancées aujourd’hui : {today}. Coût estimé ce mois-ci : {cost}.',
    enabled: 'Autoriser la recherche en arrière-plan',
    enabledHint:
      'La désactiver arrête les tâches à leur prochaine étape ; elles gardent leurs résultats.',
    concurrent: 'Tâches simultanées (plateforme)',
    queued: 'Tâches en attente au maximum',
    perUser: 'Tâches actives par utilisateur',
    daily: 'Tâches par jour (plateforme)',
    maxQueries: 'Recherches par tâche',
    maxPages: 'Pages par tâche',
    maxMinutes: 'Minutes par tâche',
    interval: 'Millisecondes entre deux recherches',
    budget: 'Budget mensuel en USD (plateforme)',
    budgetHint:
      'Les budgets utilisent vos prix estimés ci-dessous. Vide signifie sans plafond. Les recherches vont uniquement aux moteurs d’expansion ; SerpAPI n’est jamais utilisé.',
    plans: 'Offres',
    plansHint: 'Une offre sans ligne n’a pas de recherche en arrière-plan.',
    addPlan: 'Ajouter une offre',
    removePlan: 'Retirer {plan}',
    monthlyJobs: 'Tâches par utilisateur et par mois',
    maxCost: 'Dépense par tâche en USD (facultatif)',
    saved: 'Enregistré.',
    saveFailed: 'Impossible d’enregistrer la modification. Réessayez.',
    invalid: 'Vérifiez les nombres.',
    loadFailed: 'Impossible de charger les réglages.',
  },
};
