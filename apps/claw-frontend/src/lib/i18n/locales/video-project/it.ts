import type { VideoProjectLocaleTranslation } from '@/types/video-project.types';

export const videoProjectIt: VideoProjectLocaleTranslation = {
  label: 'Video',
  fallbackTitle: 'Il tuo video',
  madeByAi: "Creato con l'IA",
  kind: {
    filmed: 'Girato',
    drawn: 'Disegnato',
  },
  status: {
    awaitingStart: 'Pronto a partire',
    queued: 'In attesa',
    running: 'In creazione',
    completed: 'Pronto',
    failed: 'Non completato',
    cancelled: 'Fermato',
  },
  queue: {
    position: 'Posto {position} in coda',
    next: 'Sei il prossimo in coda',
  },
  progress: {
    label: 'Avanzamento del video',
    percent: '{percent}% fatto',
  },
  steps: {
    storyboard: 'Scrittura dello storyboard',
    pictures: 'Creazione delle immagini',
    voice: 'Registrazione della voce',
    music: 'Aggiunta della musica',
    shots: 'Riprese delle scene',
    assemble: 'Montaggio',
    check: 'Controllo del risultato',
  },
  stepStatus: {
    pending: 'In attesa',
    running: 'In corso',
    done: 'Fatto',
    failed: 'Non riuscito',
    skipped: 'Non serve',
  },
  shots: {
    heading: 'Scene',
    shot: 'Scena {number}',
    sourceSize: 'girata in {height}p',
    drawnInstead: 'disegnata al suo posto',
    retry: 'Riprova la scena {number}',
  },
  price: {
    label: 'Prezzo',
    estimate: 'Circa {price}',
    included: 'Incluso nel tuo piano',
  },
  actions: {
    start: 'Avvia',
    stop: 'Ferma',
    retry: 'Riprova',
    download: 'Scarica',
  },
  player: {
    label: 'Il tuo video',
    captions: 'Sottotitoli',
    details: '{height}p, {duration}',
    loadFailed: 'Impossibile caricare il video. Riprova tra un momento.',
    preparing: 'Preparazione del video…',
  },
  errors: {
    refused: {
      title: 'Richiesta rifiutata',
      hint: "Il creatore di video non l'ha voluto fare. Cambia la richiesta e riprova.",
    },
    vendorFailed: {
      title: 'Una scena non è stata creata',
      hint: 'Il creatore di video ha avuto un problema con una ripresa. Riprova.',
    },
    noCredit: {
      title: 'Credito insufficiente',
      hint: 'Aggiungi credito e fai di nuovo la richiesta.',
    },
    timedOut: {
      title: 'Ci ha messo troppo',
      hint: 'Il creatore di video non ha risposto in tempo. Riprova.',
    },
    assembleFailed: {
      title: 'Non è stato possibile unire le parti',
      hint: 'Le riprese sono state fatte, ma non è stato possibile unirle in un unico video. Riprova.',
    },
    unsafe: {
      title: 'Questa richiesta non è consentita',
      hint: 'Cambia la richiesta e riprova.',
    },
    unknown: {
      title: 'Qualcosa è andato storto',
      hint: 'Non è stato possibile completare il video. Riprova tra un momento.',
    },
  },
  refund: {
    given: '{amount} sono stati restituiti al tuo credito.',
    place: 'Il tuo video gratuito di questo mese è stato restituito.',
  },
  statusUnknown:
    'Non è stato possibile leggere lo stato di questo video. Ricarica la pagina per controllare.',
  actionFailures: {
    generic: 'Non è andata a buon fine. Riprova tra un momento.',
    quoteExpired:
      'Questo prezzo è scaduto. Richiedi di nuovo il video nella chat per ottenere un nuovo prezzo.',
    noCredit:
      'Non hai credito sufficiente per questo video. Aggiungi credito, poi premi di nuovo Avvia.',
    alreadyRunning:
      'Un altro tuo video è ancora in lavorazione. Aspetta che finisca o fermalo, poi premi di nuovo Avvia.',
  },
  loading: 'Caricamento del video…',
  pricing: {
    videoCredit:
      "Video filmato con l'IA, pagato con il tuo credito mensile. I video più grandi mostrano il prezzo e aspettano che tu prema Avvia.",
    freeVideo: 'Ogni mese un video disegnato gratis, con una piccola scheda finale ClawAI.',
    serviceFee:
      'I prezzi di video filmato, immagini e musica includono già la nostra commissione di servizio.',
    vendorSearchNote:
      'La ricerca web e gli strumenti di codice del fornitore di IA sono facoltativi e addebitati a ogni uso sul tuo credito. Non vengono mai usati nella Ricerca.',
    faqQuestion: 'Quanto costa un video?',
    faqAnswer:
      "Video filmato con l'IA, pagato con il tuo credito mensile. I video più grandi mostrano il prezzo e aspettano che tu prema Avvia. I prezzi di video filmato, immagini e musica includono già la nostra commissione di servizio.",
  },
};
