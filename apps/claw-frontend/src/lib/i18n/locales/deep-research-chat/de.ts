import type { DeepResearchChatLocaleTranslation } from '@/types/deep-research-chat-i18n.types';

export const deepResearchChatDe: DeepResearchChatLocaleTranslation = {
  mode: {
    label: 'Tiefenrecherche',
    tooltip: 'Ein langer Bericht mit Quellenangaben aus vielen Quellen. Läuft im Hintergrund.',
  },
  blocked: {
    planOff: 'Nicht in deinem Tarif',
    noCreditOrLimit: 'Du hast weder Guthaben noch ein Monatskontingent',
    emailNotVerified: 'Bitte zuerst die E-Mail-Adresse bestätigen',
    accountTooNew: 'Verfügbar, sobald dein Konto einen Tag alt ist',
    planUnreadable: 'Gerade nicht verfügbar',
  },
  gate: {
    paidTitle: 'Dafür werden {price} von deinem Guthaben abgebucht',
    paidBody:
      'Deine monatlichen Tiefenrecherchen sind aufgebraucht. Dafür werden {price} von deinem Guthaben abgebucht, aber nur, wenn der Auftrag startet.',
    warnTitle: 'Bevor du startest',
    warnBody: 'Dieser Auftrag verbraucht eine deiner monatlichen Tiefenrecherchen.',
    noCreditTitle: 'Du hast weder Guthaben noch ein Monatskontingent',
    noCreditBody:
      'Deine monatlichen Tiefenrecherchen sind aufgebraucht und du hast kein Guthaben. Lade Guthaben auf, um eine weitere zu starten.',
    blockedTitle: 'Tiefenrecherche ist nicht verfügbar',
    weakModel:
      'Dieses Modell ist für einen langen Bericht evtl. zu klein (kleines Kontextfenster, kleine Ausgabegrenze oder langsam). Ein stärkeres Modell schreibt einen ausführlicheren Bericht.',
    allowanceShort:
      'Dein verbleibendes KI-Kontingent reicht evtl. nicht für den ganzen Bericht. Wähle einen kürzeren Bericht oder ein anderes Modell, oder versuche es später erneut.',
    weakModelName: 'Könnte einen kurzen Bericht schreiben: {model}',
    smallerReport: 'Einen kleineren Bericht schreiben',
    slowStreaming: 'Dieses Modell streamt langsam, ein langer Bericht dauert daher lange.',
    reportWords: 'Der Bericht wird etwa {words} Wörter lang.',
    smallerReportWords: 'Einen kleineren Bericht schreiben (etwa {words} Wörter)',
    useModel: 'Mit {model} schreiben',
    topUp: 'Guthaben aufladen',
    payAndStart: '{price} bezahlen und starten',
    startAnyway: 'Trotzdem starten',
    smallOutput:
      'Dieses Modell hat eine kleine Ausgabegrenze, der Bericht fällt daher evtl. kurz aus.',
    unknownLimits:
      'Die Grenzen dieses Modells sind unbekannt, der Bericht fällt daher evtl. kurz aus.',
  },
  suggestion: {
    title: 'Tiefenrecherche dazu starten?',
    usesOne: 'Sie verbraucht eine deiner monatlichen Tiefenrecherchen.',
    run: 'Tiefenrecherche starten',
  },
  card: {
    title: 'Tiefenrecherche',
    queuePosition: 'Warteschlange: Platz {position}',
    counters: '{searches} Suchen, {pages} Seiten gelesen, {sources} Quellen',
    canLeave:
      'Du kannst diese Seite verlassen. Wir benachrichtigen dich, wenn die Recherche fertig ist.',
    openPage: 'Tiefenrecherche öffnen',
    cancelled: 'Dieser Auftrag wurde abgebrochen.',
    failed: 'Dieser Auftrag konnte nicht beendet werden.',
    loadFailed: 'Fortschritt konnte nicht geladen werden.',
    missing: 'Dieser Auftrag ist nicht mehr verfügbar.',
    stopWriting: 'Schreiben beenden',
    stopHint: 'Fertige Abschnitte bleiben erhalten, der Bericht wird als unvollständig markiert.',
    stopFailed: 'Der Bericht konnte nicht gestoppt werden.',
    sections: '{done} von {total} Abschnitten geschrieben',
  },
  stage: {
    planning: 'Fragen planen',
    searching: 'Suchen',
    reading: 'Seiten lesen',
    notes: 'Notizen machen',
    gaps: 'Lücken füllen',
    writing: 'Bericht schreiben',
    done: 'Fertig',
  },
  cancel: {
    button: 'Abbrechen',
    title: 'Diesen Auftrag abbrechen?',
    body: 'Der Auftrag wird jetzt angehalten. Wurde bereits gesucht, macht der Abbruch die Berechnung nicht rückgängig: Ein bezahlter Auftrag wird berechnet, ein enthaltener wird gezählt. Für einen Auftrag, den Sie selbst abbrechen, gibt es keine Entschädigung. Wurde noch nicht gesucht, wird nichts verbraucht.',
    confirm: 'Auftrag abbrechen',
    keep: 'Weiterlaufen lassen',
    failed: 'Der Auftrag konnte nicht abgebrochen werden.',
  },
  report: {
    title: 'Bericht der Tiefenrecherche',
    partial: 'Dieser Bericht ist kürzer als geplant. Die gefundenen Quellen sind enthalten.',
    coverage:
      '{searches} Suchen ausgeführt, {links} Links gesehen, {pages} Seiten gelesen ({notOpened} ließen sich nicht öffnen). Sprachen: {languages}.',
    coverageReplaced:
      '{replaced} der gelesenen Seiten wurden auf anderem Weg gelesen: über einen Feed, eine offene API, einen Lesedienst oder eine Archivkopie.',
    notOpened: 'Konnte nicht geöffnet werden',
    sourcesOnly:
      'Kein Modell konnte den Bericht schreiben. Die gesammelten Quellen stehen unten. Dieser Auftrag wurde nicht gezählt und dir wurde nichts berechnet.',
    noLanguages: 'nicht erfasst',
    summarize: 'Zusammenfassen',
    sources: 'Quellen ({count})',
    showAll: 'Alle {count} anzeigen',
    summaryFailed: 'Die Zusammenfassung konnte nicht geschrieben werden.',
  },
  ownership: {
    state: 'Staatlich',
    mainstream: 'Etablierte Medien',
    independent: 'Unabhängig',
    unknown: 'Nicht gekennzeichnet',
  },
  route: {
    live: 'Live gelesen',
    feed: 'Aus einem Feed',
    api: 'Über eine offene Schnittstelle',
    vendor: 'Über einen Lesedienst',
    archive: 'Aus einer Archivkopie',
    snippet: 'Nur Ausschnitt',
  },
  errors: {
    disclosureConsent:
      'Diese Frage enthält vertrauliche Angaben. Sende sie erneut und bestätige, dass sie gesendet werden dürfen.',
    disclosureCredential:
      'Diese Frage enthält ein Passwort oder einen Schlüssel. Entferne es und sende erneut.',
    consentRequired:
      'Der Preis oder dein Monatskontingent hat sich geändert. Wähle Tiefenrecherche und sende erneut.',
    refused: 'Die Tiefenrecherche konnte diesen Auftrag nicht starten.',
    unavailable:
      'Wir konnten nicht bestätigen, ob der Auftrag gestartet ist. Drücke erneut: Dieselbe Anfrage wird nie zweimal berechnet.',
    modelRequired: 'Wähle ein Modell für den Bericht und sende erneut.',
    modelNotAllowed: 'Dieses Modell steht dir für die Tiefenrecherche nicht zur Verfügung.',
    allowanceTooSmall:
      'Dein verbleibendes KI-Kontingent ist zu klein für einen Bericht. Wähle ein anderes Modell oder versuche es später.',
    writerAllowanceExhausted:
      'Dein KI-Kontingent für dieses Modell ist aufgebraucht, daher kann der Bericht nicht geschrieben werden. Wähle ein enthaltenes Modell, lade Guthaben auf oder warte, bis dein Limit zurückgesetzt wird. Es wurde nichts verbraucht.',
    notAvailableHere:
      'Die Tiefenrecherche lässt sich nur aus einer normalen Chat-Nachricht starten.',
    rerunNotSupported:
      'Eine Nachricht der Tiefenrecherche kann nicht neu erzeugt oder bearbeitet werden. Sende stattdessen eine neue Nachricht.',
    reportNotFinished: 'Der Bericht ist noch nicht fertig.',
    admissionUnavailable:
      'Die Tiefenrecherche konnte deinen Tarif nicht prüfen. Es wurde nichts berechnet. Bitte gleich erneut versuchen.',
    requestKeyTaken:
      'Diese Anfrage wurde schon für einen anderen Auftrag verwendet. Sende sie noch einmal als neue Nachricht.',
  },
  summarizePrompt: 'Fasse den obigen Bericht der Tiefenrecherche kurz zusammen.',
};
