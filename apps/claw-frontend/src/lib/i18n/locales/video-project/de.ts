import type { VideoProjectLocaleTranslation } from '@/types/video-project.types';

export const videoProjectDe: VideoProjectLocaleTranslation = {
  label: 'Video',
  fallbackTitle: 'Dein Video',
  madeByAi: 'Von KI erstellt',
  kind: {
    filmed: 'Gefilmt',
    drawn: 'Gezeichnet',
  },
  status: {
    awaitingStart: 'Bereit zum Start',
    queued: 'Wartet',
    running: 'Wird erstellt',
    completed: 'Fertig',
    failed: 'Nicht fertig geworden',
    cancelled: 'Gestoppt',
  },
  queue: {
    position: 'Platz {position} in der Warteschlange',
    next: 'Du bist als Nächstes dran',
  },
  progress: {
    label: 'Videofortschritt',
    percent: '{percent} % erledigt',
  },
  steps: {
    storyboard: 'Storyboard schreiben',
    pictures: 'Bilder erstellen',
    voice: 'Stimme aufnehmen',
    music: 'Musik hinzufügen',
    shots: 'Szenen filmen',
    assemble: 'Zusammenfügen',
    check: 'Ergebnis prüfen',
  },
  stepStatus: {
    pending: 'Wartet',
    running: 'In Arbeit',
    done: 'Fertig',
    failed: 'Fehlgeschlagen',
    skipped: 'Nicht nötig',
  },
  notices: {
    voiceNotInFreeVideo:
      'Ein kostenloses Video hat keine Sprecherstimme. In einem bezahlten Tarif kann es vertont werden.',
    voiceNotMade:
      'Dieses Video hat keine Stimme: Sie konnte nicht erstellt werden. Du kannst das Video erneut anfordern.',
  },
  shots: {
    heading: 'Szenen',
    shot: 'Szene {number}',
    sourceSize: 'in {height}p gefilmt',
    drawnInstead: 'stattdessen gezeichnet',
    retry: 'Szene {number} erneut versuchen',
  },
  price: {
    label: 'Preis',
    estimate: 'Ca. {price}',
    included: 'In deinem Tarif enthalten',
  },
  actions: {
    start: 'Starten',
    stop: 'Stoppen',
    retry: 'Erneut versuchen',
    download: 'Herunterladen',
  },
  player: {
    label: 'Dein Video',
    captions: 'Untertitel',
    details: '{height}p, {duration}',
    loadFailed: 'Das Video konnte nicht geladen werden. Versuche es gleich noch einmal.',
    preparing: 'Dein Video wird vorbereitet …',
  },
  errors: {
    refused: {
      title: 'Anfrage abgelehnt',
      hint: 'Der Videoersteller hat dies nicht erstellt. Ändere die Anfrage und frage erneut.',
    },
    vendorFailed: {
      title: 'Eine Szene ließ sich nicht erstellen',
      hint: 'Beim Erstellen einer Einstellung ist ein Problem aufgetreten. Versuchen Sie es erneut.',
    },
    noCredit: {
      title: 'Nicht genug Guthaben',
      hint: 'Lade Guthaben auf und frage dann erneut.',
    },
    timedOut: {
      title: 'Das hat zu lange gedauert',
      hint: 'Der Videoersteller hat nicht rechtzeitig geantwortet. Versuche es erneut.',
    },
    assembleFailed: {
      title: 'Die Teile ließen sich nicht zusammenfügen',
      hint: 'Die Einstellungen wurden erstellt, konnten aber nicht zu einem Video zusammengefügt werden. Versuchen Sie es erneut.',
    },
    unsafe: {
      title: 'Diese Anfrage ist nicht erlaubt',
      hint: 'Ändere die Anfrage und frage erneut.',
    },
    unknown: {
      title: 'Etwas ist schiefgelaufen',
      hint: 'Das Video konnte nicht fertiggestellt werden. Versuche es gleich noch einmal.',
    },
  },
  refund: {
    given: '{amount} wurden deinem Guthaben gutgeschrieben.',
    place: 'Dein kostenloses Video für diesen Monat wurde zurückgegeben.',
  },
  readFailures: {
    temporary:
      'Der Status dieses Videos konnte gerade nicht gelesen werden. Versuche es gleich noch einmal.',
    off: 'Videos sind gerade abgeschaltet. Dein Video erscheint hier wieder, sobald sie wieder an sind.',
    gone: 'Dieses Video ist nicht mehr verfügbar.',
  },
  actionFailures: {
    generic: 'Das hat nicht geklappt. Versuche es gleich noch einmal.',
    quoteExpired:
      'Dieser Preis ist abgelaufen. Bitten Sie im Chat erneut um das Video, um einen neuen Preis zu erhalten.',
    noCredit:
      'Ihr Guthaben reicht für dieses Video nicht aus. Laden Sie Guthaben auf und drücken Sie dann erneut auf Start.',
    alreadyRunning:
      'Ein anderes Video von Ihnen wird noch erstellt. Warten Sie, bis es fertig ist, oder stoppen Sie es, und drücken Sie dann erneut auf Start.',
  },
  loading: 'Dein Video wird geladen …',
  pricing: {
    videoCredit:
      'KI-Videos mit echten Aufnahmen, bezahlt aus Ihrem Monatsguthaben. Größere Videos zeigen den Preis und warten, bis Sie auf Start drücken.',
    freeVideo: 'Jeden Monat ein kostenloses gezeichnetes Video, mit einer kleinen ClawAI-Endkarte.',
    mediaNote:
      'Vorlesen, Bilder, kurze Videoclips und Musik werden nach Nutzung aus Ihrem Guthaben bezahlt.',
    serviceFee: 'Die Preise für Video, Bilder und Musik enthalten bereits unsere Servicegebühr.',
    vendorSearchNote:
      'In bezahlten Tarifen nutzen manche Antworten die eigene Websuche oder die Code-Werkzeuge des KI-Anbieters; jede Nutzung wird von Ihrem Guthaben abgebucht.',
    faqQuestion: 'Was kostet ein Video?',
    faqAnswer:
      'KI-Videos mit echten Aufnahmen, bezahlt aus Ihrem Monatsguthaben. Größere Videos zeigen den Preis und warten, bis Sie auf Start drücken. Die Preise für gefilmte Videos, Bilder und Musik enthalten bereits unsere Servicegebühr.',
  },
};
