import type { FeatureAccessTranslation } from '@/types/feature-access-i18n.types';

export const featureAccessFr: FeatureAccessTranslation = {
  names: {
    LIVE_VIDEOS: 'Directs et vidéos',
    HIGHLIGHTS: 'Studio des temps forts',
    THREAD_GENERATION: 'Création de Threads',
  },
  state: { ENABLED: 'Incluse', LOCKED: 'Verrouillée (offre de mise à niveau)', HIDDEN: 'Masquée' },
  reason: {
    ROLE: 'Le rôle de votre compte ne l’inclut pas.',
    PLAN_LOCKED: 'Votre forfait ne l’inclut pas.',
    PLAN_HIDDEN: 'Elle n’est pas disponible avec votre forfait.',
    PLATFORM_CLOSED: 'Elle est désactivée pour le moment.',
  },
  locked: {
    navHint: 'Verrouillée dans votre forfait',
    title: '{feature} est verrouillée dans votre forfait',
    description:
      'Passez à un forfait supérieur pour lancer de nouveaux travaux. Ce que vous avez déjà créé reste à vous.',
    upgrade: 'Voir les forfaits',
    dialogTitle: 'Changez de forfait pour utiliser {feature}',
    later: 'Plus tard',
  },
  hidden: {
    keepTitle: 'Vous ne pouvez pas lancer de nouveaux travaux dans {feature}',
    keepDescription:
      'Ce que vous avez déjà créé reste ici : vous pouvez l’ouvrir, le télécharger, le dépublier et le supprimer.',
    pageTitle: 'Cette page n’est pas disponible',
    pageDescription: '{feature} n’est pas disponible pour ce compte.',
    back: 'Retour au tableau de bord',
  },
  unknown: {
    title: 'Nous n’avons pas pu vérifier votre accès',
    description: 'Réessayez dans un instant. Rien n’a été modifié.',
  },
  plan: {
    included: 'incluse',
    notIncluded: 'non incluse',
    threadsUnlimited: 'illimité',
    threadsNone: 'non incluse',
    threadsPerMonth: '{count} par mois',
    threadsTotal: '{total} au total',
    threadsPerMonthAndTotal: '{count} par mois, {total} au total',
  },
  usage: {
    title: 'Fonctions du produit',
    liveMinutes: '{used} minutes gratuites sur {total} utilisées ce mois-ci',
    jobsOfLimit: '{used} vidéos sur {limit} ce mois-ci',
    jobsUnlimited: '{used} vidéos ce mois-ci, sans limite mensuelle',
    threadsOfLimit: '{used} Threads sur {limit} ce mois-ci',
    threadsOfTotal: '{used} Threads sur {limit} au total',
    threadsUnlimited: '{used} Threads, sans limite',
    locked: 'Verrouillée dans votre forfait : voir les forfaits',
    unavailable: 'Chargement impossible. Réessayez plus tard.',
    manageLive: 'Gérer vos anciennes sessions en direct',
    manageHighlights: 'Gérer les extraits déjà créés',
  },
  threads: {
    revisionUnavailable:
      'Créer une nouvelle version n’est pas disponible pour votre compte : cette suggestion ne peut pas être appliquée. Vous pouvez la refuser.',
  },
  chat: {
    localOnlyPicker:
      'Cette conversation est uniquement locale : seuls les modèles de ce serveur sont proposés.',
  },
  admin: {
    planSection: 'Fonctions du produit',
    planSectionHelp:
      'Activée, verrouillée avec une offre ou masquée. Le rôle doit aussi l’autoriser ; les administrateurs y ont toujours droit.',
    threadsPerMonth: 'Threads par mois',
    threadsLifetime: 'Threads au total (toute la vie du compte)',
    threadsHelp:
      'Seuls ces deux nombres limitent la création de Threads. Vide : sans plafond ; 0 : aucun.',
    noCap: 'Sans plafond',
    threadAllowanceInvalid: 'Saisissez un entier de 0 à 100000 ou laissez le champ vide.',
    byPlanTitle: 'Accès par forfait',
    byPlanHelp: 'Ce que propose chaque forfait actif. Ce qui a déjà été créé reste gérable.',
    needsPlanPermission: 'Modifier l’accès des forfaits nécessite le droit de gérer les forfaits.',
    loadError: 'Impossible de charger cette liste.',
    planSaved: 'Accès du forfait enregistré.',
    planSaveError: 'L’accès du forfait n’a pas pu être enregistré.',
    ownLimits: 'A ses propres limites ci-dessous',
    sharedLimits: 'Utilise les limites par défaut',
    addLimits: 'Ajouter ses propres limites',
    stateFor: '{feature} dans {plan}',
    byRoleTitle: 'Accès par rôle',
    byRoleHelp:
      'Lecture seule. Le rôle doit accorder la fonction en plus du forfait ; modifiez-le dans l’éditeur de rôles.',
    needsRolePermission: 'Voir les rôles nécessite le droit de gérer les permissions.',
    alwaysAllowed: 'Toujours autorisé',
    roleAllowed: 'Autorisé',
    roleDenied: 'Non autorisé',
  },
  lookup: {
    title: 'Consulter un utilisateur',
    help: 'Collez l’identifiant depuis la page Utilisateurs.',
    userId: 'Identifiant utilisateur',
    search: 'Consulter',
    invalidId:
      'Un identifiant ne contient que des lettres, chiffres, traits d’union et tirets bas.',
    error: 'Impossible de charger l’utilisation. Vérifiez l’identifiant.',
    planUnknown:
      'Le service de comptes n’a pas pu indiquer le forfait : ses chiffres ne sont pas affichés.',
    unknown: 'Inconnu',
    allowed: 'Autorisé',
    denied: 'Non autorisé',
    minutes: '{count} min',
    months: 'Derniers mois',
    monthRow: '{month} : {free} min gratuites, {paid} min payantes',
    recentJobs: 'Travaux récents',
    jobRow: '{id} : {status}, {charged} facturés',
    fields: {
      plan: 'Forfait',
      access: 'Accès',
      freeMinutesPerMonth: 'Minutes gratuites par mois',
      paidPerMinute: 'Prix par minute payante',
      recordedVideoMax: 'Vidéo enregistrée la plus longue',
      concurrentSessions: 'Sessions simultanées',
      openSessions: 'Sessions ouvertes',
      chargedThisMonth: 'Facturé en {month}',
      jobsThisMonth: 'Vidéos ce mois-ci',
      jobsDay: 'Vidéos des dernières 24 heures',
      activeJobs: 'Travaux en cours',
      probesToday: 'Vérifications de source aujourd’hui',
      storedClips: 'Extraits stockés',
      platformCost: 'Coût plateforme ce mois-ci',
    },
  },
  liveAdmin: {
    planLimitsHelp:
      'Les deux derniers champs de chaque forfait sont facultatifs : vides, les valeurs de la plateforme ci-dessous s’appliquent.',
    planRecordedVideo: 'Vidéo enregistrée la plus longue (minutes)',
    planConcurrentSessions: 'Sessions en direct simultanées',
    platformValue: 'Valeur plateforme',
    recordedVideoMax: 'Vidéo enregistrée la plus longue, plateforme (minutes, 0 = désactivé)',
    visionBilling: 'Facturation de la vision',
    visionActualCost: 'Facturer le coût réel',
    visionIncluded: 'Incluse dans le prix à la minute',
    twitchClientId: 'Identifiant client Twitch',
    twitchHelp: 'Lettres et chiffres uniquement. Vide : la valeur du serveur s’applique.',
    contextTitle: 'Fiche de contexte documentée',
    contextHelp: 'ClawAI paie ces appels de modèles, les budgets se règlent donc ici.',
    contextEnabled: 'Afficher la fiche de contexte',
    context: {
      maxKeywords: 'Mots-clés ({min} à {max})',
      maxQueries: 'Requêtes de recherche ({min} à {max})',
      researchDepth: 'Profondeur de recherche ({min} à {max})',
      refreshSeconds: 'Actualiser toutes les, secondes ({min} à {max})',
      minTranscriptChars: 'Caractères de transcription avant la première fiche ({min} à {max})',
    },
    conflictTitle: 'Quelqu’un a d’abord enregistré une version plus récente',
    conflictDescription:
      'Vos modifications sont toujours là mais n’ont pas été enregistrées. Notez-les puis chargez la dernière version.',
    reload: 'Charger la dernière version',
  },
  highlightAdmin: {
    freeAndProbesTitle: 'Travaux gratuits et vérifications de source',
    rollbackWarning:
      'Vide : la valeur par défaut du serveur, en gris, s’applique. Ne les définissez qu’une fois tout retour à un ancien serveur exclu : un ancien serveur refuse une version qui les contient.',
    freeDailyBudget: 'Dépense plateforme pour les travaux gratuits par jour (USD)',
    probesPerDay: 'Vérifications de source par utilisateur et par jour',
    freeCostToday: 'Coût plateforme des travaux gratuits aujourd’hui',
  },
  youtubeSetup: {
    notConfigured: 'Non configurée : en attente de l’identifiant et du secret Google',
    configuredOff: 'Configurée, désactivée',
    ready: 'Configurée et activée',
    missingEncryption:
      'Le serveur n’a pas de clé de chiffrement : aucun secret ne peut être stocké.',
    missingClientId: 'L’identifiant client OAuth manque.',
    missingSecret: 'Le secret du client manque ou doit être ressaisi.',
    missingRedirect:
      'L’adresse du serveur a changé : réenregistrez l’application et mettez à jour l’URI de redirection chez Google.',
    policyUploadsOff:
      'Les envois sont encore désactivés dans la politique ci-dessus : activez-les une fois l’application prête.',
    stepsTitle: 'Configuration dans Google Cloud',
    step1:
      'Créez ou choisissez un projet dans la console Google Cloud et activez YouTube Data API v3.',
    step2:
      'Configurez l’écran de consentement OAuth et ajoutez les deux champs d’accès youtube.upload et youtube.readonly.',
    step3: 'Créez un client OAuth de type application Web.',
    step4: 'Ajoutez l’adresse de redirection ci-dessous aux URI de redirection autorisés.',
    step5: 'Collez ici l’identifiant et le secret du client, activez l’application et enregistrez.',
    step6:
      'Activez les envois YouTube dans la politique. Google peut devoir vérifier l’application avant que beaucoup d’utilisateurs s’y connectent.',
  },
  rbac: {
    signOutWarning:
      'Enregistrer un nouveau rôle déconnecte cet utilisateur de tous ses appareils. Il se reconnecte avec ses nouveaux droits.',
    rolePickerUnavailable: 'Changer les rôles nécessite le droit de gérer les permissions.',
    changeRoleTitle: 'Changer le rôle de {user} ?',
    changeRoleConfirm: 'Changer le rôle',
    copyFromUser: 'Copier depuis le rôle User',
  },
  longContext: {
    title: 'Tarif des longs prompts',
    help: 'Au-delà du seuil, toute la requête est facturée à ces tarifs. Laissez tout vide s’il n’y en a pas.',
    threshold: 'Seuil (tokens du prompt)',
    input: 'Entrée par million de tokens (USD)',
    cachedInput: 'Entrée en cache par million (USD, facultatif)',
    output: 'Sortie par million de tokens (USD)',
    thresholdInvalid: 'Saisissez un nombre entier de tokens, 1 ou plus.',
    allThree: 'Le tarif des longs prompts exige un seuil, un tarif d’entrée et un tarif de sortie.',
  },
  errors: {
    FEATURE_NOT_PERMITTED: 'Le rôle de votre compte ne le permet pas.',
    FEATURE_NOT_IN_PLAN: 'Votre forfait ne l’inclut pas. Changez de forfait pour l’utiliser.',
    FEATURE_PLATFORM_CLOSED: 'Cette fonction est désactivée pour le moment.',
    FEATURE_ACCESS_UNAVAILABLE: 'Impossible de vérifier votre accès. Réessayez dans un instant.',
    sessionDetached: 'L’analyse IA s’est arrêtée',
    LIVE_SESSION_LIMIT:
      'Vous avez déjà le maximum de sessions en direct simultanées de votre forfait. Fermez-en une et réessayez.',
    ROLE_NOT_ASSIGNABLE: 'Ce rôle ne peut pas être attribué à des utilisateurs.',
    ROLE_HAS_USERS: 'Des utilisateurs ont encore ce rôle. Attribuez-leur d’abord un autre rôle.',
    ROLE_SLUG_TAKEN: 'Un autre rôle utilise déjà cet identifiant.',
    ROLE_SYSTEM_PROTECTED: 'Un rôle intégré ne peut pas être modifié ainsi.',
    ROLE_ADMIN_LOCKOUT:
      'Après ce changement, plus personne ne pourrait gérer les rôles : il a été refusé.',
  },
};
