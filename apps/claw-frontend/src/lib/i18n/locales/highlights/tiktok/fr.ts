import type { HighlightTiktokLocaleTranslation } from '@/types/highlight-tiktok-i18n.types';

export const highlightsTiktokFr: HighlightTiktokLocaleTranslation = {
  tiktok: {
    cardTitle: 'Publication sur TikTok',
    cardDescription:
      'Connectez TikTok pour publier des clips depuis ici. C’est facultatif : le téléchargement reste possible.',
    loading: 'Chargement de vos comptes TikTok…',
    error: 'Impossible de charger vos comptes TikTok.',
    notConfigured:
      'La publication sur TikTok n’est pas encore configurée. Téléchargez les clips et publiez-les vous-même.',
    disabled: 'La publication sur TikTok est désactivée pour le moment.',
    noAccounts: 'Aucun compte TikTok connecté.',
    connect: 'Connecter TikTok',
    connectAnother: 'Connecter un autre compte',
    reconnect: 'Reconnecter',
    disconnect: 'Déconnecter',
    disconnectTitle: 'Déconnecter ce compte TikTok ?',
    disconnectDescription:
      'Les publications en attente de ce compte sont annulées. Les vidéos déjà sur TikTok y restent.',
    disconnected: 'Compte TikTok déconnecté.',
    connectError: 'Impossible de connecter TikTok. Réessayez.',
    adminSetup: 'Configurer la publication sur TikTok',
    termsLink: 'Conditions d’utilisation de TikTok',
    privacyLink: 'Politique de confidentialité de TikTok',
    callbackTitle: 'Connexion à TikTok',
    callbackWorking: 'Finalisation de la connexion…',
    callbackConnected: 'Connecté à {nickname}.',
    callbackDenied: 'Vous n’avez pas donné accès, rien n’a été connecté.',
    callbackInvalid: 'Ce lien de connexion n’est pas valide. Recommencez la connexion.',
    callbackBack: 'Retour à Highlight Studio',
    postClip: 'Publier sur TikTok',
    postAll: 'Tout publier sur TikTok',
    ownChannelNeeded:
      'Pour publier sur TikTok des clips de vos vidéos YouTube, connectez d’abord la chaîne YouTube qui les possède.',
    dialogTitle: 'Publier ce clip sur TikTok',
    dialogAllTitle: 'Publier tous les clips prêts sur TikTok',
    dialogDescription:
      'Rien n’est envoyé à TikTok avant que vous acceptiez ci-dessous et appuyiez sur le bouton.',
    accountLabel: 'Compte TikTok',
    postingAs: 'Publication sur {nickname}',
    creatorLoading: 'Vérification de votre compte auprès de TikTok…',
    creatorError:
      'TikTok n’a pas répondu au sujet de votre compte. Publication impossible pour l’instant ; réessayez plus tard.',
    clipsTitle: 'Ce qui sera publié',
    titleLabel: 'Légende de {title}',
    titleCount: '{count} sur {max} caractères',
    preview: 'Lire l’aperçu',
    previewLabel: 'Aperçu de {title}',
    tooLong: 'est trop long pour ce compte ({seconds} secondes au maximum) et est écarté.',
    noClips: 'Il ne reste aucun clip de ce format à publier sur ce compte.',
    privacyLabel: 'Qui peut voir cette vidéo',
    privacyPlaceholder: 'Choisissez qui peut la voir',
    unauditedNote:
      'TikTok n’a pas encore terminé l’audit de ClawAI pour la publication publique : pour l’instant seul « Moi uniquement » est possible, et votre compte TikTok doit être privé au moment de la publication. Pour publier en public, téléchargez le clip et importez-le vous-même dans TikTok.',
    brandedPrivateNote: 'La visibilité d’un contenu de marque ne peut pas être privée.',
    brandedUnaudited:
      'Pas encore disponible : un contenu de marque ne peut pas être privé et, tant que TikTok n’a pas terminé l’audit de ClawAI, seules les publications privées sont possibles.',
    interactionsTitle: 'Autoriser les utilisateurs à',
    allowComment: 'Commenter',
    allowDuet: 'Faire un Duo',
    allowStitch: 'Coller (Stitch)',
    interactionDisabled: 'désactivé dans vos réglages TikTok',
    disclosureLabel: 'Signaler le contenu de la vidéo',
    disclosureHint:
      'Activez si la vidéo promeut des biens ou des services contre une contrepartie.',
    yourBrand: 'Votre marque',
    yourBrandHint: 'Vous faites votre promotion ou celle de votre entreprise.',
    brandedContent: 'Contenu de marque',
    brandedContentHint: 'Vous faites la promotion d’une autre marque ou d’un tiers.',
    labelPromotional: 'Votre vidéo sera signalée comme « Contenu promotionnel ».',
    labelPartnership: 'Votre vidéo sera signalée comme « Partenariat rémunéré ».',
    disclosureRequired:
      'Indiquez si votre contenu fait votre promotion, celle d’un tiers ou les deux.',
    consentMusic: 'En publiant, vous acceptez la {music} de TikTok.',
    consentBranded: 'En publiant, vous acceptez la {policy} et la {music} de TikTok.',
    musicLink: 'Confirmation d’utilisation de la musique',
    brandedPolicyLink: 'Politique relative au contenu de marque',
    processingNote:
      'Après la publication, TikTok peut prendre quelques minutes pour traiter la vidéo avant de l’afficher sur votre profil.',
    deleteNote:
      'Après la publication sur TikTok, ClawAI supprime les fichiers du format publié, sauf si une autre publication ou un autre envoi en a encore besoin. Les autres formats sont conservés.',
    submit: 'Publier',
    submitSchedule: 'Programmer les publications',
    queued: 'La publication TikTok attend son envoi.',
    submitError: 'Impossible de créer la publication TikTok.',
    sourceNotOwned: 'Connectez la chaîne YouTube propriétaire de la vidéo source, puis réessayez.',
    needsAccount: 'Connectez d’abord un compte TikTok sur la page Highlight Studio.',
    needsPrivacy: 'Choisissez qui peut voir cette vidéo.',
    needsConsent: 'Cochez la case pour accepter avant de publier.',
    needsRights: 'Confirmez que vous détenez les droits sur cette vidéo.',
    startLabel: 'La première vidéo est publiée le',
    startHint:
      'La première vidéo est publiée dans les {minutes} minutes à partir de maintenant ou de votre dernière publication en attente, et toutes dans les {hours} heures.',
    previewTitle: 'Heures de publication',
    previewHint:
      'Vous pouvez modifier chaque heure. Changer le début ou l’intervalle efface vos modifications.',
    timeLabel: 'Heure de publication de {title}',
    holdRule: 'Deux vidéos consécutives sont espacées de {minutes} minutes au maximum.',
    dailyRule:
      'Au plus {limit} publications par compte en 24 heures ({used} utilisées). Les vidéos en trop passent au lendemain.',
    rollsOver: 'Limite quotidienne : publication vers {time}.',
    problems: {
      gapTooLarge:
        'Deux vidéos consécutives peuvent être espacées de {minutes} minutes au maximum.',
      tooFar: 'Chaque vidéo doit être publiée dans les {hours} heures à venir.',
      firstTooLate:
        'La première vidéo doit être publiée dans les {minutes} minutes à partir de maintenant ou de votre dernière publication en attente.',
    },
    postsTitle: 'Publications TikTok',
    postsError: 'Impossible de charger les publications TikTok.',
    scheduledFor: 'Publication le {time}',
    postedAt: 'Publiée le {time}',
    cancel: 'Annuler la publication',
    cancelError: 'Impossible d’annuler la publication.',
    failReason:
      'Réessayez dans quelques minutes, ou téléchargez le clip et importez-le dans TikTok. Code pour l’assistance : {reason}',
    failReasons: {
      unaudited:
        'TikTok n’a pas encore terminé l’audit de ClawAI pour la publication publique et n’accepte donc que les publications privées pour l’instant. Publiez en « Moi uniquement » avec votre compte TikTok en privé, ou téléchargez le clip et importez-le vous-même dans TikTok.',
      domainNotVerified:
        'TikTok n’a pas pu confirmer l’adresse de téléchargement de ClawAI. C’est un problème de configuration de notre côté, pas du vôtre. Pour l’instant, téléchargez le clip et importez-le dans TikTok.',
      videoPullFailed: 'TikTok n’a pas pu télécharger le clip. Réessayez dans quelques minutes.',
      privacyMismatch:
        'Le choix de visibilité que vous avez fait n’est plus disponible sur votre compte TikTok. Vérifiez vos réglages de confidentialité TikTok et publiez à nouveau.',
      tooManyPosts:
        'Votre compte TikTok a atteint la limite quotidienne de publications faites par des applications. Réessayez demain.',
      banned:
        'TikTok n’autorise pas ce compte à publier via des applications. Importez le clip vous-même dans TikTok.',
      userCap:
        'TikTok a atteint sa limite quotidienne de publications ClawAI. Réessayez demain, ou téléchargez le clip et importez-le dans TikTok.',
      rateLimit: 'TikTok a demandé à ClawAI de ralentir. Réessayez dans quelques minutes.',
      videoRejected:
        'TikTok n’a pas accepté ce fichier vidéo (format, durée ou cadence d’images). Téléchargez le clip et essayez de l’importer dans TikTok.',
      reconnect: 'TikTok ne laisse plus ClawAI publier pour vous. Reconnectez votre compte TikTok.',
      cancelledAtTikTok: 'La publication a été annulée sur TikTok.',
      tiktokSide: 'TikTok a rencontré une erreur de son côté. Réessayez dans quelques minutes.',
    },
    processingHint: 'TikTok traite la vidéo. Cela peut prendre quelques minutes.',
    publishedHint: 'Son affichage sur votre profil peut prendre quelques minutes.',
    untitledClip: 'Clip sans légende',
  },
  tiktokPrivacy: {
    PUBLIC_TO_EVERYONE: 'Tout le monde',
    MUTUAL_FOLLOW_FRIENDS: 'Amis',
    FOLLOWER_OF_CREATOR: 'Abonnés',
    SELF_ONLY: 'Moi uniquement',
  },
  tiktokStatus: {
    QUEUED: 'En attente',
    POSTING: 'Envoi en cours',
    PROCESSING: 'Traitement par TikTok',
    PUBLISHED: 'Publiée',
    FAILED: 'Échec',
    CANCELLED: 'Annulée',
    OUTCOME_UNKNOWN: 'Résultat inconnu',
  },
  admin: {
    tiktokTitle: 'Application TikTok pour publier des clips',
    tiktokClientKey: 'Clé client',
    tiktokSecretRequired: 'Saisissez le secret de cette clé client.',
    tiktokPullUrlPrefix: 'Adresse de téléchargement dont TikTok doit vérifier le domaine',
    tiktokCopyPullUrl: 'Copier l’adresse de téléchargement',
    tiktokAudited: 'TikTok a validé l’audit de la Content Posting API',
    tiktokAuditedHint:
      'C’est l’audit de la Content Posting API de TikTok, pas l’examen de l’application : une application approuvée peut rester non auditée. Laissez-le désactivé tant que TikTok n’a pas confirmé la réussite de l’audit. Désactivé, seules les publications « Moi uniquement » sont acceptées, et ClawAI le désactive seul si TikTok refuse une publication publique.',
    tiktokNotConfigured: 'Non configurée : clé client et secret TikTok attendus',
    tiktokMissingKey: 'La clé client est manquante.',
    tiktokMissingRedirect:
      'L’adresse du serveur a changé : enregistrez à nouveau l’application et mettez à jour l’adresse de redirection chez TikTok.',
    tiktokUpdatedAt: 'Dernier enregistrement : {time}',
    tiktokStepsTitle: 'Configuration chez TikTok for Developers',
    tiktokStep1:
      'Sur developers.tiktok.com, créez une application Web avec les liens vers vos pages de conditions et de confidentialité.',
    tiktokStep2:
      'Ajoutez Login Kit et Content Posting API, activez Direct Post et demandez seulement user.info.basic et video.publish.',
    tiktokStep3: 'Dans Login Kit, ajoutez exactement l’adresse de redirection ci-dessous.',
    tiktokStep4:
      'Dans URL properties, vérifiez le domaine de l’adresse de téléchargement ci-dessous (forme domaine, enregistrement DNS TXT).',
    tiktokStep5: 'Collez ici la clé client et le secret, activez l’application et enregistrez.',
    tiktokStep6:
      'Demandez l’audit de la Content Posting API (distinct de l’examen de l’application) et n’activez l’interrupteur d’audit qu’une fois que TikTok confirme sa réussite.',
    tiktokScheduleMaxGapMinutes: 'TikTok : écart maximal entre publications (minutes)',
    tiktokDefaultGapMinutes: 'TikTok : écart proposé entre publications (minutes)',
    tiktokScheduleMaxHoldHours: 'TikTok : attente maximale avant publication (heures)',
    tiktokScheduleLateGraceMinutes: 'TikTok : retard toléré d’une heure choisie (minutes)',
    tiktokDailyPostsPerAccount: 'TikTok : publications par compte en 24 heures',
    tiktokMaxAccountsPerUser: 'TikTok : comptes par utilisateur',
    tiktokMaxPendingPostsPerUser: 'TikTok : publications en attente par utilisateur',
    tiktokMaxHeldBytes:
      'TikTok : fichiers gardés pour les publications en attente, par utilisateur (Gio)',
    tiktokPullUrlMinutes: 'TikTok : durée de validité du lien de téléchargement (minutes)',
    tiktokMaxPostAttempts: 'TikTok : tentatives par publication',
    tiktokProcessingTimeoutHours: 'TikTok : délai limite de traitement (heures)',
    tiktokRetryDelayMinutes: 'TikTok : attente avant nouvel essai (minutes)',
  },
  errors: {
    tiktokNotConfigured: 'La publication sur TikTok n’est pas encore configurée sur ce serveur.',
    tiktokDisabled: 'La publication sur TikTok est désactivée pour le moment.',
    tiktokReconnect: 'Reconnectez votre compte TikTok.',
    tiktokAccountTaken: 'Ce compte TikTok est déjà connecté à un autre utilisateur de ClawAI.',
    tiktokAccountLimit: 'Vous avez atteint le nombre maximal de comptes TikTok connectés.',
    tiktokConnectExpired: 'La connexion à TikTok a pris trop de temps. Recommencez.',
    tiktokDenied: 'L’accès à TikTok n’a pas été accordé.',
    tiktokScopeMissing: 'Autorisez les deux permissions demandées par TikTok, puis reconnectez.',
    tiktokUnavailable: 'TikTok n’a pas répondu. Réessayez plus tard.',
    tiktokCannotPostNow:
      'Ce compte TikTok ne peut pas publier pour l’instant. Réessayez plus tard.',
    tiktokPrivacyNotAllowed: 'Cette visibilité n’est pas autorisée pour cette publication.',
    tiktokInteractionNotAllowed:
      'Commentaires, Duo ou Coller sont désactivés dans vos réglages TikTok. Décochez et réessayez.',
    tiktokDisclosureInvalid: 'Vérifiez les choix de signalement du contenu.',
    tiktokConsentRequired: 'Acceptez la déclaration avant de publier.',
    tiktokClipTooLong: 'Un clip est plus long que ce que ce compte peut publier.',
    tiktokPrivateOnly:
      'TikTok n’a pas encore terminé l’audit de ClawAI pour la publication publique. Pour l’instant, seules les publications « Moi uniquement » depuis un compte TikTok privé fonctionnent, ou téléchargez le clip et importez-le dans TikTok.',
    tiktokDuplicate: 'Ce clip est déjà en attente ou publié sur ce compte.',
    tiktokPendingLimit: 'Trop de publications en attente. Annulez-en une ou patientez.',
    tiktokHoldExpired: 'La publication n’a pas pu partir à temps et a été arrêtée.',
    tiktokOutcomeUnknown:
      'TikTok n’a pas confirmé la publication. Vérifiez votre compte avant de republier.',
    tiktokPostFailed: 'TikTok n’a pas accepté la publication.',
  },
};
