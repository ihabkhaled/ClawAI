import type { DeepResearchChatLocaleTranslation } from '@/types/deep-research-chat-i18n.types';

export const deepResearchChatFr: DeepResearchChatLocaleTranslation = {
  mode: {
    label: 'Recherche approfondie',
    tooltip:
      'Un long rapport sourcé, issu de nombreuses sources. La recherche s’exécute en arrière-plan.',
  },
  blocked: {
    planOff: 'Pas dans votre forfait',
    noCreditOrLimit: 'Vous n’avez ni crédit ni limite mensuelle',
    emailNotVerified: 'Vérifiez d’abord votre e-mail',
    accountTooNew: 'Disponible quand votre compte a un jour',
    planUnreadable: 'Indisponible pour le moment',
  },
  gate: {
    paidTitle: 'Cette tâche coûte {price}, prélevés sur votre crédit',
    paidBody:
      'Vos tâches de recherche approfondie du mois sont utilisées. Cette tâche coûte {price}, prélevés sur votre crédit, et seulement si elle démarre.',
    warnTitle: 'Avant de commencer',
    warnBody: 'Cette tâche utilise l’une de vos tâches de recherche approfondie mensuelles.',
    noCreditTitle: 'Vous n’avez ni crédit ni limite mensuelle',
    noCreditBody:
      'Vous avez utilisé vos tâches de recherche approfondie du mois et n’avez plus de crédit. Ajoutez du crédit pour en lancer une autre.',
    blockedTitle: 'La recherche approfondie n’est pas disponible',
    weakModel:
      'Ce modèle est peut-être trop petit pour un long rapport (petite fenêtre de contexte, petite limite de sortie ou lent). Un modèle plus puissant écrit un rapport plus complet.',
    allowanceShort:
      'Votre quota d’IA restant ne couvre peut-être pas tout le rapport. Choisissez un rapport plus court ou un autre modèle, ou réessayez plus tard.',
    weakModelName: 'Peut écrire un rapport court : {model}',
    smallerReport: 'Écrire un rapport plus court',
    slowStreaming: 'Ce modèle écrit lentement : un long rapport prendra beaucoup de temps.',
    reportWords: 'Le rapport fera environ {words} mots.',
    smallerReportWords: 'Écrire un rapport plus court (environ {words} mots)',
    useModel: 'L’écrire avec {model}',
    topUp: 'Ajouter du crédit',
    payAndStart: 'Payer {price} et démarrer',
    startAnyway: 'Démarrer quand même',
    smallOutput: 'Ce modèle a une petite limite de sortie : le rapport peut être court.',
    unknownLimits: 'Les limites de ce modèle sont inconnues : le rapport peut être court.',
  },
  suggestion: {
    title: 'Lancer une recherche approfondie sur ceci ?',
    usesOne: 'Elle utilise l’une de vos tâches de recherche approfondie mensuelles.',
    run: 'Lancer la recherche approfondie',
  },
  card: {
    title: 'Recherche approfondie',
    queuePosition: 'En file d’attente : place {position}',
    counters: '{searches} recherches, {pages} pages lues, {sources} sources',
    canLeave: 'Vous pouvez quitter cette page. Nous vous préviendrons à la fin.',
    openPage: 'Ouvrir la recherche approfondie',
    cancelled: 'Cette tâche a été annulée.',
    failed: 'Cette tâche n’a pas pu être terminée.',
    loadFailed: 'Impossible de charger la progression.',
    missing: 'Cette tâche n’est plus disponible.',
    stopWriting: 'Arrêter la rédaction',
    stopHint: 'Les sections terminées sont conservées et le rapport est marqué comme partiel.',
    stopFailed: 'Impossible d’arrêter le rapport.',
    sections: '{done} sections sur {total} rédigées',
  },
  stage: {
    planning: 'Planification des questions',
    searching: 'Recherche',
    reading: 'Lecture des pages',
    notes: 'Prise de notes',
    gaps: 'Comblement des lacunes',
    writing: 'Rédaction du rapport',
    done: 'Terminé',
  },
  cancel: {
    button: 'Annuler',
    title: 'Annuler cette tâche ?',
    body: 'La tâche s’arrête maintenant. Si des recherches ont déjà été lancées, l’annulation n’efface pas le débit : une tâche payante est facturée et une tâche incluse est décomptée. Nous ne compensons pas une tâche que vous choisissez d’arrêter. Si aucune recherche n’a encore été lancée, rien n’est consommé.',
    confirm: 'Annuler la tâche',
    keep: 'Continuer',
    failed: 'Impossible d’annuler la tâche.',
  },
  report: {
    title: 'Rapport de recherche approfondie',
    partial: 'Ce rapport est plus court que prévu. Il conserve les sources trouvées.',
    coverage:
      '{searches} recherches effectuées, {links} liens vus, {pages} pages lues ({notOpened} n’ont pas pu être ouvertes). Langues : {languages}.',
    coverageReplaced:
      '{replaced} des pages lues l’ont été autrement : par un flux, une API ouverte, un service de lecture ou une copie d’archive.',
    notOpened: 'Impossible à ouvrir',
    sourcesOnly:
      'Aucun modèle n’a pu écrire le rapport. Les sources réunies sont ci-dessous. Cette tâche n’a pas été comptée et rien n’a été facturé.',
    noLanguages: 'non renseignées',
    summarize: 'Résumer',
    sources: 'Sources ({count})',
    showAll: 'Tout afficher ({count})',
    summaryFailed: 'Impossible de rédiger le résumé.',
  },
  ownership: {
    state: 'D’État',
    mainstream: 'Grands médias',
    independent: 'Indépendant',
    unknown: 'Sans étiquette',
  },
  route: {
    live: 'Lue en direct',
    feed: 'Depuis un flux',
    api: 'Depuis une API ouverte',
    vendor: 'Via un service de lecture',
    archive: 'Depuis une copie d’archive',
    snippet: 'Extrait seulement',
  },
  errors: {
    disclosureConsent:
      'Cette question contient des informations sensibles. Renvoyez-la et confirmez qu’elles peuvent être envoyées.',
    disclosureCredential:
      'Cette question contient un mot de passe ou une clé. Retirez-le et renvoyez.',
    consentRequired:
      'Le prix ou votre compteur mensuel a changé. Choisissez la recherche approfondie et envoyez à nouveau.',
    refused: 'La recherche approfondie n’a pas pu démarrer cette tâche.',
    unavailable:
      'Nous n’avons pas pu confirmer si la tâche a démarré. Appuyez à nouveau : la même demande n’est jamais facturée deux fois.',
    modelRequired: 'Choisissez un modèle pour rédiger le rapport, puis renvoyez.',
    modelNotAllowed: 'Ce modèle n’est pas disponible pour vous en recherche approfondie.',
    allowanceTooSmall:
      'Votre quota d’IA restant est trop petit pour rédiger un rapport. Choisissez un autre modèle ou réessayez plus tard.',
    writerAllowanceExhausted:
      'Votre quota d’IA pour ce modèle est épuisé, le rapport n’a donc pas pu être rédigé. Choisissez un modèle inclus, ajoutez du crédit ou attendez la réinitialisation de votre limite. Rien n’a été dépensé.',
    notAvailableHere:
      'La recherche approfondie ne peut être lancée que depuis un message de chat normal.',
    rerunNotSupported:
      'Un message de recherche approfondie ne peut pas être régénéré ni modifié. Envoyez un nouveau message.',
    reportNotFinished: 'Le rapport n’est pas encore terminé.',
    admissionUnavailable:
      'La recherche approfondie n’a pas pu vérifier votre forfait. Rien n’a été facturé. Réessayez dans un instant.',
    requestKeyTaken:
      'Cette demande a déjà servi pour une autre tâche. Envoyez-la de nouveau comme un nouveau message.',
  },
  summarizePrompt: 'Résume brièvement le rapport de recherche approfondie ci-dessus.',
};
