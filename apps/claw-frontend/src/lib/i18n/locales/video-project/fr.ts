import type { VideoProjectLocaleTranslation } from '@/types/video-project.types';

export const videoProjectFr: VideoProjectLocaleTranslation = {
  label: 'Vidéo',
  fallbackTitle: 'Votre vidéo',
  madeByAi: 'Créé par IA',
  kind: {
    filmed: 'Filmée',
    drawn: 'Dessinée',
  },
  status: {
    awaitingStart: 'Prête à démarrer',
    queued: 'En attente',
    running: 'En cours de création',
    completed: 'Prête',
    failed: 'Non terminée',
    cancelled: 'Arrêtée',
  },
  queue: {
    position: 'Place {position} dans la file',
    next: 'Vous êtes le prochain dans la file',
  },
  progress: {
    label: 'Progression de la vidéo',
    percent: '{percent} % fait',
  },
  steps: {
    storyboard: 'Écriture du storyboard',
    pictures: 'Création des images',
    voice: 'Enregistrement de la voix',
    music: 'Ajout de la musique',
    shots: 'Tournage des plans',
    assemble: 'Assemblage',
    check: 'Vérification du résultat',
  },
  stepStatus: {
    pending: 'En attente',
    running: 'En cours',
    done: 'Terminé',
    failed: 'Échec',
    skipped: 'Inutile',
  },
  notices: {
    voiceNotInFreeVideo:
      'Une vidéo gratuite n’a pas de voix. Avec une offre payante, elle peut être commentée.',
    voiceNotMade:
      'Cette vidéo n’a pas de voix : elle n’a pas pu être créée. Vous pouvez redemander la vidéo.',
  },
  shots: {
    heading: 'Plans',
    shot: 'Plan {number}',
    sourceSize: 'filmé en {height}p',
    drawnInstead: 'dessiné à la place',
    retry: 'Réessayer le plan {number}',
  },
  price: {
    label: 'Prix',
    estimate: 'Environ {price}',
    included: 'Inclus dans votre offre',
  },
  actions: {
    start: 'Démarrer',
    stop: 'Arrêter',
    retry: 'Réessayer',
    download: 'Télécharger',
  },
  player: {
    label: 'Votre vidéo',
    captions: 'Sous-titres',
    details: '{height}p, {duration}',
    loadFailed: "La vidéo n'a pas pu être chargée. Réessayez dans un instant.",
    preparing: 'Préparation de votre vidéo…',
  },
  errors: {
    refused: {
      title: 'Demande refusée',
      hint: 'Le créateur de vidéo a refusé de la faire. Modifiez la demande et réessayez.',
    },
    vendorFailed: {
      title: "Un plan n'a pas pu être créé",
      hint: 'Le créateur de vidéo a rencontré un problème sur un plan. Réessayez.',
    },
    noCredit: {
      title: 'Crédit insuffisant',
      hint: 'Ajoutez du crédit, puis refaites la demande.',
    },
    timedOut: {
      title: "C'était trop long",
      hint: "Le créateur de vidéo n'a pas répondu à temps. Réessayez.",
    },
    assembleFailed: {
      title: "Les parties n'ont pas pu être assemblées",
      hint: "Les plans ont été créés, mais n'ont pas pu être assemblés en une seule vidéo. Réessayez.",
    },
    unsafe: {
      title: "Cette demande n'est pas autorisée",
      hint: 'Modifiez la demande et réessayez.',
    },
    unknown: {
      title: 'Un problème est survenu',
      hint: "La vidéo n'a pas pu être terminée. Réessayez dans un instant.",
    },
  },
  refund: {
    given: '{amount} ont été rendus à votre crédit.',
    place: 'Votre vidéo gratuite de ce mois a été rendue.',
  },
  readFailures: {
    temporary:
      'L’état de cette vidéo n’a pas pu être lu pour le moment. Réessayez dans un instant.',
    off: 'Les vidéos sont désactivées pour le moment. Votre vidéo réapparaîtra ici à leur réactivation.',
    gone: 'Cette vidéo n’est plus disponible.',
  },
  actionFailures: {
    generic: "Cela n'a pas abouti. Réessayez dans un instant.",
    quoteExpired:
      'Ce prix a expiré. Redemandez la vidéo dans le chat pour obtenir un nouveau prix.',
    noCredit:
      'Votre crédit ne suffit pas pour cette vidéo. Ajoutez du crédit, puis appuyez de nouveau sur Démarrer.',
    alreadyRunning:
      "Une autre de vos vidéos est encore en cours de création. Attendez qu'elle se termine ou arrêtez-la, puis appuyez de nouveau sur Démarrer.",
  },
  loading: 'Chargement de votre vidéo…',
  pricing: {
    videoCredit:
      'Vidéo filmée par IA, payée avec votre crédit mensuel. Les vidéos plus importantes affichent le prix et attendent que vous appuyiez sur Démarrer.',
    freeVideo: 'Chaque mois, une vidéo dessinée gratuite, avec une petite carte de fin ClawAI.',
    mediaNote:
      'La lecture à voix haute, les images, les courts clips vidéo et la musique sont payés avec votre crédit, à l’usage.',
    serviceFee:
      'Les prix de la vidéo, des images et de la musique incluent déjà nos frais de service.',
    vendorSearchNote:
      'Avec les offres payantes, certaines réponses utilisent la recherche web ou les outils de code du fournisseur d’IA, et chaque utilisation est prélevée sur votre crédit.',
    faqQuestion: 'Combien coûte une vidéo ?',
    faqAnswer:
      'Vidéo filmée par IA, payée avec votre crédit mensuel. Les vidéos plus importantes affichent le prix et attendent que vous appuyiez sur Démarrer. Les prix de la vidéo filmée, des images et de la musique incluent déjà nos frais de service.',
  },
};
