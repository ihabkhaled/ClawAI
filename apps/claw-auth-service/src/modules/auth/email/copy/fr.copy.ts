import { AuthEmailKind } from '../../enums/auth-email-kind.enum';
import type { AuthEmailDictionary } from '../types/auth-email-copy.type';

// French (formal "vous") translation of en.copy.ts, which remains the source of
// truth: every key, every order and every null here mirrors the English file.
export const FR_AUTH_EMAIL_DICTIONARY: AuthEmailDictionary = {
  chrome: {
    greeting: 'Bonjour {value},',
    greetingFallback: 'Bonjour,',
    signOff: 'Cordialement,',
    teamName: "L'équipe ClawAI",
    footerNote:
      'Ce message automatique concerne votre compte ClawAI. Merci de ne pas y répondre — les réponses envoyées à cette adresse ne sont pas lues.',
    linkLabel: 'Ouvrir ce lien',
    rightsReserved: 'Tous droits réservés.',
  },
  emails: {
    [AuthEmailKind.VERIFICATION]: {
      subject: 'Confirmez votre adresse e-mail pour activer votre compte ClawAI',
      preheader: "Il ne reste qu'une étape : confirmez votre adresse et votre compte sera prêt.",
      heading: 'Confirmez votre adresse e-mail',
      intro:
        "Nous vous remercions d'avoir créé un compte ClawAI. Pour la sécurité de votre compte, nous devons confirmer que cette adresse vous appartient.",
      bodyLines: [
        "Votre compte a été créé, mais il n'est pas encore actif. Tant que cette adresse n'est pas confirmée, vous ne pourrez pas vous connecter.",
        'Sélectionnez le bouton ci-dessous pour confirmer votre adresse et terminer la configuration de votre compte.',
      ],
      actionLabel: 'Confirmer mon adresse e-mail',
      fallbackNote:
        "Si le bouton ne fonctionne pas, copiez l'adresse ci-dessous dans votre navigateur :",
      expiryNote: 'Pour des raisons de sécurité, ce lien de confirmation expire dans {expiry}.',
      securityNote:
        "Si vous n'êtes pas à l'origine de la création d'un compte ClawAI, vous pouvez ignorer ce message en toute sécurité — aucun compte ne sera activé sans cette confirmation.",
    },
    [AuthEmailKind.PASSWORD_RESET]: {
      subject: 'Réinitialisez votre mot de passe ClawAI',
      preheader: 'Utilisez le lien sécurisé ci-dessous pour choisir un nouveau mot de passe.',
      heading: 'Réinitialisez votre mot de passe',
      intro:
        'Nous avons reçu une demande de réinitialisation du mot de passe du compte ClawAI associé à cette adresse.',
      bodyLines: [
        "Sélectionnez le bouton ci-dessous pour choisir un nouveau mot de passe. Votre mot de passe actuel reste valable tant que vous ne l'avez pas fait.",
        'Pour votre sécurité, une nouvelle connexion pourra vous être demandée sur vos autres appareils après ce changement.',
      ],
      actionLabel: 'Choisir un nouveau mot de passe',
      fallbackNote:
        "Si le bouton ne fonctionne pas, copiez l'adresse ci-dessous dans votre navigateur :",
      expiryNote:
        "Pour des raisons de sécurité, ce lien de réinitialisation expire dans {expiry} et ne peut être utilisé qu'une seule fois.",
      securityNote:
        "Si vous n'avez pas demandé de réinitialisation, aucune action n'est nécessaire — votre mot de passe n'a pas été modifié. Si cette situation se reproduit, veuillez contacter notre équipe d'assistance.",
    },
    [AuthEmailKind.TEMPORARY_PASSWORD]: {
      subject: 'Un mot de passe temporaire a été émis pour votre compte ClawAI',
      preheader:
        'Connectez-vous avec le mot de passe temporaire, puis définissez-en un nouveau sans attendre.',
      heading: 'Votre mot de passe temporaire',
      intro:
        'Un administrateur a émis un mot de passe temporaire pour votre compte ClawAI. Votre ancien mot de passe ne fonctionne plus.',
      bodyLines: [
        'Votre mot de passe temporaire est : {value}',
        "Connectez-vous avec ce mot de passe : il vous sera immédiatement demandé d'en choisir un nouveau. Ne communiquez ce mot de passe à personne.",
      ],
      actionLabel: 'Se connecter à ClawAI',
      fallbackNote:
        "Si le bouton ne fonctionne pas, copiez l'adresse ci-dessous dans votre navigateur :",
      expiryNote: 'Veuillez vous connecter et modifier ce mot de passe dès que possible.',
      securityNote:
        "Si vous ne vous attendiez pas à ce message, contactez immédiatement notre équipe d'assistance — une personne disposant d'un accès administrateur a modifié vos identifiants de connexion.",
    },
    [AuthEmailKind.EMAIL_CHANGE_OTP]: {
      subject: 'Votre code de vérification pour la modification de votre adresse e-mail ClawAI',
      preheader: "Saisissez ce code pour confirmer le changement d'adresse sur votre compte.",
      heading: "Confirmez ce changement d'adresse",
      intro:
        "Une demande de modification de l'adresse e-mail de votre compte ClawAI vers {value} a été enregistrée. Pour continuer, confirmez-la depuis votre adresse actuelle.",
      bodyLines: [
        'Saisissez ce code de vérification dans la fenêtre de navigateur où vous avez commencé la modification.',
      ],
      actionLabel: null,
      fallbackNote: null,
      expiryNote:
        'Ce code expire dans {expiry}. Ne le communiquez jamais à personne, pas même à nos collaborateurs.',
      securityNote:
        "Si vous n'êtes pas à l'origine de cette demande, ne saisissez pas le code. Modifiez immédiatement votre mot de passe et contactez notre équipe d'assistance — une autre personne pourrait avoir accès à votre compte.",
    },
    [AuthEmailKind.EMAIL_CHANGE_CONFIRM]: {
      subject: 'Confirmez votre nouvelle adresse e-mail ClawAI',
      preheader: 'Confirmez cette adresse pour achever le transfert de votre compte vers celle-ci.',
      heading: 'Confirmez votre nouvelle adresse',
      intro:
        "Cette adresse a été indiquée comme nouvelle adresse e-mail d'un compte ClawAI. Une dernière confirmation suffit pour finaliser le changement.",
      bodyLines: [
        'Une fois confirmée, cette adresse deviendra celle que vous utiliserez pour vous connecter et celle à laquelle nous enverrons les messages relatifs à votre compte.',
      ],
      actionLabel: 'Confirmer cette adresse',
      fallbackNote:
        "Si le bouton ne fonctionne pas, copiez l'adresse ci-dessous dans votre navigateur :",
      expiryNote: 'Pour des raisons de sécurité, ce lien de confirmation expire dans {expiry}.',
      securityNote:
        'Si vous ne vous attendiez pas à ce message, ignorez-le. Le changement ne peut pas aboutir sans cette confirmation.',
    },
    [AuthEmailKind.EMAIL_CHANGE_COMPLETED]: {
      subject: "L'adresse e-mail de votre compte ClawAI a été modifiée",
      preheader: "Une confirmation que l'adresse de votre compte a bien été modifiée.",
      heading: 'Votre adresse e-mail a été modifiée',
      intro:
        "L'adresse e-mail utilisée pour vous connecter à votre compte ClawAI a été modifiée. Ce message est envoyé à votre ancienne adresse afin que vous en conserviez une trace.",
      bodyLines: [
        'Les messages relatifs à votre compte seront désormais envoyés à la nouvelle adresse, qui servira également à la connexion.',
      ],
      actionLabel: null,
      fallbackNote: null,
      expiryNote: null,
      securityNote:
        "Si vous n'êtes pas à l'origine de ce changement, contactez immédiatement notre équipe d'assistance — une autre personne pourrait avoir accès à votre compte.",
    },
    [AuthEmailKind.THREAD_READY_FOR_REVIEW]: {
      subject: 'Le brouillon de votre Thread est prêt à être relu',
      preheader: 'Lisez-le, puis approuvez-le pour le publier ou demandez des modifications.',
      heading: 'Votre Thread est prêt pour votre relecture',
      intro:
        'Les auteurs, le Judge et le Critic ont terminé votre Thread. Il est enregistré en privé et rien n’est encore public.',
      bodyLines: [
        'Ouvrez-le pour lire le brouillon et ses sources. Il n’est publié que si vous l’approuvez.',
      ],
      actionLabel: 'Relire mon Thread',
      fallbackNote:
        "Si le bouton ne fonctionne pas, copiez l'adresse ci-dessous dans votre navigateur :",
      expiryNote: null,
      securityNote:
        'Vous recevez ce message parce que vous avez lancé un Thread sur ClawAI. Vous pouvez désactiver ces e-mails dans vos paramètres de notifications.',
    },
    [AuthEmailKind.THREAD_PUBLISHED]: {
      subject: 'Votre Thread est maintenant public',
      preheader: 'Les lecteurs peuvent l’ouvrir dès maintenant.',
      heading: 'Votre Thread est en ligne',
      intro:
        '« {value} » est maintenant publié sur ClawAI. Toute personne disposant du lien peut le lire.',
      bodyLines: [
        'Vous pouvez le partager, voir combien de personnes l’ont lu ou le dépublier à tout moment depuis votre page Threads.',
      ],
      actionLabel: 'Ouvrir mon Thread',
      fallbackNote:
        "Si le bouton ne fonctionne pas, copiez l'adresse ci-dessous dans votre navigateur :",
      expiryNote: null,
      securityNote:
        'Vous recevez ce message parce que vous avez lancé un Thread sur ClawAI. Vous pouvez désactiver ces e-mails dans vos paramètres de notifications.',
    },
    [AuthEmailKind.THREAD_FAILED]: {
      subject: 'Votre Thread n’a pas pu être terminé',
      preheader: 'La dépense réservée a été libérée. Vous pouvez réessayer.',
      heading: 'Votre Thread n’a pas pu être terminé',
      intro:
        'Un problème est survenu pendant la rédaction de votre Thread, qui n’a pas pu être achevé.',
      bodyLines: [
        'La dépense réservée a été libérée et notre équipe a été prévenue. Vous pouvez le relancer depuis votre page Threads.',
      ],
      actionLabel: 'Aller à mes Threads',
      fallbackNote:
        "Si le bouton ne fonctionne pas, copiez l'adresse ci-dessous dans votre navigateur :",
      expiryNote: null,
      securityNote:
        'Vous recevez ce message parce que vous avez lancé un Thread sur ClawAI. Vous pouvez désactiver ces e-mails dans vos paramètres de notifications.',
    },
    [AuthEmailKind.THREAD_COMMENTED]: {
      subject: 'Nouveau commentaire sur votre Thread',
      preheader: 'Quelqu’un a rejoint la discussion.',
      heading: 'Nouveau commentaire sur votre Thread',
      intro: 'Quelqu’un a commenté « {value} ».',
      bodyLines: ['Ouvrez le Thread pour le lire et rejoindre la conversation.'],
      actionLabel: 'Ouvrir le Thread',
      fallbackNote:
        "Si le bouton ne fonctionne pas, copiez l'adresse ci-dessous dans votre navigateur :",
      expiryNote: null,
      securityNote:
        'Vous recevez ce message parce que vous participez à ce Thread sur ClawAI. Vous pouvez désactiver ces e-mails dans vos paramètres de notification.',
    },
    [AuthEmailKind.THREAD_COMMENT_REPLIED]: {
      subject: 'Quelqu’un a répondu à votre commentaire',
      preheader: 'Ouvrez la conversation pour lire la réponse.',
      heading: 'Quelqu’un a répondu à votre commentaire',
      intro: 'Une réponse a été ajoutée à votre commentaire sur « {value} ».',
      bodyLines: ['Ouvrez le Thread pour le lire et rejoindre la conversation.'],
      actionLabel: 'Ouvrir le Thread',
      fallbackNote:
        "Si le bouton ne fonctionne pas, copiez l'adresse ci-dessous dans votre navigateur :",
      expiryNote: null,
      securityNote:
        'Vous recevez ce message parce que vous participez à ce Thread sur ClawAI. Vous pouvez désactiver ces e-mails dans vos paramètres de notification.',
    },
    [AuthEmailKind.THREAD_MENTIONED]: {
      subject: 'Vous avez été mentionné dans un commentaire',
      preheader: 'Quelqu’un vous a identifié dans une discussion.',
      heading: 'Vous avez été mentionné dans un commentaire',
      intro: 'Vous avez été mentionné dans un commentaire sur « {value} ».',
      bodyLines: ['Ouvrez le Thread pour le lire et rejoindre la conversation.'],
      actionLabel: 'Ouvrir le Thread',
      fallbackNote:
        "Si le bouton ne fonctionne pas, copiez l'adresse ci-dessous dans votre navigateur :",
      expiryNote: null,
      securityNote:
        'Vous recevez ce message parce que vous participez à ce Thread sur ClawAI. Vous pouvez désactiver ces e-mails dans vos paramètres de notification.',
    },
    [AuthEmailKind.THREAD_REACTED]: {
      subject: 'Votre Thread a reçu une réaction',
      preheader: 'Un lecteur a réagi à votre Thread.',
      heading: 'Votre Thread a reçu une réaction',
      intro: 'Un lecteur a réagi à « {value} ».',
      bodyLines: ['Ouvrez le Thread pour le lire et rejoindre la conversation.'],
      actionLabel: 'Ouvrir le Thread',
      fallbackNote:
        "Si le bouton ne fonctionne pas, copiez l'adresse ci-dessous dans votre navigateur :",
      expiryNote: null,
      securityNote:
        'Vous recevez ce message parce que vous participez à ce Thread sur ClawAI. Vous pouvez désactiver ces e-mails dans vos paramètres de notification.',
    },
    [AuthEmailKind.THREAD_COMMENT_REACTED]: {
      subject: 'Quelqu’un a aimé votre commentaire',
      preheader: 'Votre commentaire est apprécié.',
      heading: 'Quelqu’un a aimé votre commentaire',
      intro: 'Votre commentaire sur « {value} » a reçu un j’aime.',
      bodyLines: ['Ouvrez le Thread pour le lire et rejoindre la conversation.'],
      actionLabel: 'Ouvrir le Thread',
      fallbackNote:
        "Si le bouton ne fonctionne pas, copiez l'adresse ci-dessous dans votre navigateur :",
      expiryNote: null,
      securityNote:
        'Vous recevez ce message parce que vous participez à ce Thread sur ClawAI. Vous pouvez désactiver ces e-mails dans vos paramètres de notification.',
    },
    [AuthEmailKind.THREAD_CHANGE_REQUESTED]: {
      subject: 'Une modification a été suggérée pour votre Thread',
      preheader: 'Examinez la suggestion, puis acceptez-la ou refusez-la.',
      heading: 'Une modification a été suggérée pour votre Thread',
      intro: 'Un lecteur a suggéré une modification de « {value} ».',
      bodyLines: ['Ouvrez le Thread pour le lire et rejoindre la conversation.'],
      actionLabel: 'Ouvrir le Thread',
      fallbackNote:
        "Si le bouton ne fonctionne pas, copiez l'adresse ci-dessous dans votre navigateur :",
      expiryNote: null,
      securityNote:
        'Vous recevez ce message parce que vous participez à ce Thread sur ClawAI. Vous pouvez désactiver ces e-mails dans vos paramètres de notification.',
    },
    [AuthEmailKind.THREAD_CHANGE_ACCEPTED]: {
      subject: 'Votre suggestion a été acceptée',
      preheader: 'L’auteur l’appliquera au Thread.',
      heading: 'Votre suggestion a été acceptée',
      intro: 'L’auteur de « {value} » a accepté la modification que vous avez suggérée.',
      bodyLines: ['Nous vous préviendrons quand le Thread sera mis à jour.'],
      actionLabel: 'Voir mes suggestions',
      fallbackNote:
        "Si le bouton ne fonctionne pas, copiez l'adresse ci-dessous dans votre navigateur :",
      expiryNote: null,
      securityNote:
        'Vous recevez ce message parce que vous participez à ce Thread sur ClawAI. Vous pouvez désactiver ces e-mails dans vos paramètres de notification.',
    },
    [AuthEmailKind.THREAD_CHANGE_APPLIED]: {
      subject: 'Votre suggestion est maintenant dans le Thread',
      preheader: 'Le Thread a été mis à jour avec votre idée.',
      heading: 'Votre suggestion a été appliquée',
      intro: '« {value} » a été mis à jour avec la modification que vous avez suggérée.',
      bodyLines: ['Merci d’avoir aidé à l’améliorer. Vous êtes cité sur la page du Thread.'],
      actionLabel: 'Ouvrir le Thread',
      fallbackNote:
        "Si le bouton ne fonctionne pas, copiez l'adresse ci-dessous dans votre navigateur :",
      expiryNote: null,
      securityNote:
        'Vous recevez ce message parce que vous participez à ce Thread sur ClawAI. Vous pouvez désactiver ces e-mails dans vos paramètres de notification.',
    },
    [AuthEmailKind.THREAD_CHANGE_DECLINED]: {
      subject: 'Votre suggestion n’a pas été retenue',
      preheader: 'L’auteur a décidé de ne pas l’appliquer.',
      heading: 'Votre suggestion a été refusée',
      intro:
        'L’auteur de « {value} » a décidé de ne pas appliquer la modification que vous avez suggérée.',
      bodyLines: ['Vous pouvez lire sa réponse éventuelle dans Mes suggestions.'],
      actionLabel: 'Voir mes suggestions',
      fallbackNote:
        "Si le bouton ne fonctionne pas, copiez l'adresse ci-dessous dans votre navigateur :",
      expiryNote: null,
      securityNote:
        'Vous recevez ce message parce que vous participez à ce Thread sur ClawAI. Vous pouvez désactiver ces e-mails dans vos paramètres de notification.',
    },
    [AuthEmailKind.MCP_SERVER_APPROVED]: {
      subject: 'Votre serveur MCP a été approuvé',
      preheader: "Vous pouvez l'utiliser dans le chat dès maintenant.",
      heading: 'Votre serveur MCP est approuvé',
      intro: '« {value} » a été approuvé par un administrateur.',
      bodyLines: [
        'Ses outils sont maintenant disponibles dans vos conversations. Vous pouvez le désactiver ou modifier les autorisations de ses outils à tout moment depuis la page des serveurs MCP.',
      ],
      actionLabel: 'Ouvrir mes serveurs MCP',
      fallbackNote:
        "Si le bouton ne fonctionne pas, copiez l'adresse ci-dessous dans votre navigateur :",
      expiryNote: null,
      securityNote:
        'Vous recevez ce message parce que vous avez ajouté un serveur MCP sur ClawAI. Vous pouvez désactiver ces e-mails dans vos paramètres de notifications.',
    },
    [AuthEmailKind.MCP_SERVER_REJECTED]: {
      subject: "Votre serveur MCP n'a pas été approuvé",
      preheader: 'Ouvrez la page pour voir la raison.',
      heading: "Votre serveur MCP n'a pas été approuvé",
      intro: "« {value} » n'a pas été approuvé par un administrateur.",
      bodyLines: [
        'Ouvrez la page des serveurs MCP pour voir la raison. Vous pouvez supprimer le serveur et en ajouter un corrigé.',
      ],
      actionLabel: 'Ouvrir mes serveurs MCP',
      fallbackNote:
        "Si le bouton ne fonctionne pas, copiez l'adresse ci-dessous dans votre navigateur :",
      expiryNote: null,
      securityNote:
        'Vous recevez ce message parce que vous avez ajouté un serveur MCP sur ClawAI. Vous pouvez désactiver ces e-mails dans vos paramètres de notifications.',
    },
    [AuthEmailKind.HIGHLIGHTS_READY]: {
      subject: 'Vos clips marquants sont prêts',
      preheader:
        'Téléchargez-les maintenant : ils seront bientôt supprimés. Les obtenir à nouveau se paie à nouveau.',
      heading: 'Vos clips marquants sont prêts',
      intro: 'Highlight Studio a terminé votre tâche.',
      bodyLines: [
        'Prévisualisez vos clips, modifiez leurs titres et leurs tags, et téléchargez tout ce que vous voulez garder.',
        'À la fin du délai de téléchargement, les clips, miniatures, sous-titres, titres, descriptions et tags sont supprimés définitivement. Pour les obtenir à nouveau, vous devez lancer une nouvelle tâche et payer à nouveau.',
      ],
      actionLabel: 'Ouvrir mes clips marquants',
      fallbackNote:
        "Si le bouton ne fonctionne pas, copiez l'adresse ci-dessous dans votre navigateur :",
      expiryNote: 'Téléchargez-les avant le {expiry}.',
      securityNote:
        'Vous recevez ce message parce que vous avez lancé une tâche dans Highlight Studio sur ClawAI. Vous pouvez désactiver ces e-mails dans vos paramètres de notifications.',
    },
    [AuthEmailKind.HIGHLIGHTS_FAILED]: {
      subject: 'Votre tâche n’a produit aucun clip',
      preheader: 'Ouvrez la tâche pour voir ce qui s’est passé.',
      heading: 'Aucun clip n’a été créé',
      intro: 'Highlight Studio n’a pas pu créer de clips à partir de votre vidéo.',
      bodyLines: [
        'Ouvrez la tâche pour en voir la raison. Vous pouvez en lancer une nouvelle avec une autre vidéo ou d’autres réglages.',
      ],
      actionLabel: 'Ouvrir la tâche',
      fallbackNote:
        "Si le bouton ne fonctionne pas, copiez l'adresse ci-dessous dans votre navigateur :",
      expiryNote: null,
      securityNote:
        'Vous recevez ce message parce que vous avez lancé une tâche dans Highlight Studio sur ClawAI. Vous pouvez désactiver ces e-mails dans vos paramètres de notifications.',
    },
    [AuthEmailKind.YOUTUBE_REAUTH_REQUIRED]: {
      subject: 'Reconnectez votre chaîne YouTube',
      preheader: 'Les envois sont suspendus jusqu’à la reconnexion.',
      heading: 'Votre chaîne YouTube doit être reconnectée',
      intro: 'ClawAI n’a plus accès à votre chaîne YouTube associée.',
      bodyLines: [
        'Les envois en attente pour cette chaîne sont suspendus. Reconnectez-la dans Highlight Studio pour continuer. Vous pouvez toujours télécharger vos clips.',
      ],
      actionLabel: 'Reconnecter YouTube',
      fallbackNote:
        "Si le bouton ne fonctionne pas, copiez l'adresse ci-dessous dans votre navigateur :",
      expiryNote: null,
      securityNote:
        'Vous recevez ce message parce que vous avez associé une chaîne YouTube à Highlight Studio sur ClawAI. Vous pouvez désactiver ces e-mails dans vos paramètres de notifications.',
    },
    [AuthEmailKind.DEEP_RESEARCH_NEEDS_ANSWER]: {
      subject: 'Votre recherche approfondie vous attend',
      preheader:
        'Votre plafond de dépense est atteint. Ajoutez de l’argent ou terminez maintenant avant l’échéance.',
      heading: 'Votre recherche approfondie vous attend',
      intro:
        'La recherche approfondie que vous avez lancée a atteint le plafond de dépense que vous aviez fixé.',
      bodyLines: [
        'Ouvrez-la pour ajouter de l’argent et continuer, ou pour terminer maintenant. Sans réponse avant l’échéance, nous rédigeons le rapport à partir de ce qui a été trouvé.',
      ],
      actionLabel: 'Répondre maintenant',
      fallbackNote:
        "Si le bouton ne fonctionne pas, copiez l'adresse ci-dessous dans votre navigateur :",
      expiryNote: null,
      securityNote:
        'Vous recevez ce message parce que vous avez lancé une recherche approfondie sur ClawAI. Vous pouvez désactiver ces e-mails dans vos paramètres de notifications.',
    },
    [AuthEmailKind.DEEP_RESEARCH_EXPIRING]: {
      subject: 'Votre rapport de recherche approfondie sera bientôt supprimé',
      preheader: 'Ouvrez-le pour en garder une copie avant sa date de suppression.',
      heading: 'Votre rapport de recherche approfondie sera bientôt supprimé',
      intro: 'Un de vos rapports de recherche approfondie approche de sa date de suppression.',
      bodyLines: [
        'Ouvrez-le pour voir la date et télécharger une copie. Après cette date, le rapport et ses sources sont supprimés définitivement.',
      ],
      actionLabel: 'Ouvrir ma recherche',
      fallbackNote:
        "Si le bouton ne fonctionne pas, copiez l'adresse ci-dessous dans votre navigateur :",
      expiryNote: null,
      securityNote:
        'Vous recevez ce message parce que vous avez lancé une recherche approfondie sur ClawAI. Vous pouvez désactiver ces e-mails dans vos paramètres de notifications.',
    },
    [AuthEmailKind.DEEP_RESEARCH_READY]: {
      subject: 'Votre recherche approfondie est prête',
      preheader: 'Ouvrez Recherche approfondie pour voir les résultats.',
      heading: 'Votre recherche est prête',
      intro: 'ClawAI a terminé la recherche approfondie que vous avez lancée.',
      bodyLines: [
        'Ouvrez-la pour lire les résultats et leurs sources, ou ajoutez-les à une conversation.',
      ],
      actionLabel: 'Ouvrir ma recherche',
      fallbackNote:
        "Si le bouton ne fonctionne pas, copiez l'adresse ci-dessous dans votre navigateur :",
      expiryNote: null,
      securityNote:
        'Vous recevez ce message parce que vous avez lancé une recherche approfondie sur ClawAI. Vous pouvez désactiver ces e-mails dans vos paramètres de notifications.',
    },
    [AuthEmailKind.DEEP_RESEARCH_FAILED]: {
      subject: 'Votre recherche approfondie n’a pas abouti',
      preheader: 'Ouvrez Recherche approfondie pour voir ce qui s’est passé.',
      heading: 'Votre recherche n’a pas abouti',
      intro: 'La recherche approfondie que vous avez lancée s’est arrêtée avant la fin.',
      bodyLines: [
        'Ouvrez-la pour voir ce qui s’est passé et ce qui a été collecté. Vous pouvez en lancer une nouvelle.',
      ],
      actionLabel: 'Ouvrir ma recherche',
      fallbackNote:
        "Si le bouton ne fonctionne pas, copiez l'adresse ci-dessous dans votre navigateur :",
      expiryNote: null,
      securityNote:
        'Vous recevez ce message parce que vous avez lancé une recherche approfondie sur ClawAI. Vous pouvez désactiver ces e-mails dans vos paramètres de notifications.',
    },
    [AuthEmailKind.SEARCH_PROVIDER_OUT_OF_CREDIT]: {
      subject: 'Un fournisseur de recherche n’a plus de crédit',
      preheader: 'Ouvrez l’écran des fournisseurs pour retirer la marque.',
      heading: 'Un fournisseur de recherche n’a plus de crédit',
      intro:
        'Un fournisseur de recherche a signalé que son crédit est épuisé ; ClawAI ne l’interroge donc plus.',
      bodyLines: [
        'Les autres fournisseurs continuent de répondre. Rechargez le compte chez le fournisseur, puis retirez la marque « crédit épuisé » sur l’écran des fournisseurs.',
      ],
      actionLabel: 'Ouvrir les fournisseurs de recherche',
      fallbackNote:
        "Si le bouton ne fonctionne pas, copiez l'adresse ci-dessous dans votre navigateur :",
      expiryNote: null,
      securityNote:
        'Vous recevez ceci parce que vous êtes administrateur sur ClawAI. Vous pouvez désactiver ces e-mails dans vos paramètres de notification.',
    },
    [AuthEmailKind.HIGHLIGHT_SOURCE_FETCH_LIMITED]: {
      subject: "Récupération vidéo : limite mensuelle d'exécutions atteinte",
      preheader: "Changez d'offre pour rétablir les liens YouTube.",
      heading: "Récupération vidéo : limite mensuelle d'exécutions atteinte",
      intro:
        "Apify a refusé la récupération payante car l'offre du compte a atteint sa limite mensuelle d'exécutions.",
      bodyLines: [
        "La récupération est suspendue jusqu'à demain (UTC). Après le changement d'offre, appuyez sur Tester dans la carte de récupération Highlight pour reprendre aussitôt.",
      ],
      actionLabel: 'Ouvrir les réglages Highlight',
      fallbackNote:
        "Si le bouton ne fonctionne pas, copiez l'adresse ci-dessous dans votre navigateur :",
      expiryNote: null,
      securityNote:
        'Vous recevez ceci parce que vous êtes administrateur sur ClawAI. Vous pouvez désactiver ces e-mails dans vos paramètres de notification.',
    },
  },
};
