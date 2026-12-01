import type { FeatureAccessTranslation } from '@/types/feature-access-i18n.types';

export const featureAccessDe: FeatureAccessTranslation = {
  names: {
    LIVE_VIDEOS: 'Live & Videos',
    HIGHLIGHTS: 'Highlight-Studio',
    THREAD_GENERATION: 'Threads erstellen',
  },
  state: { ENABLED: 'Enthalten', LOCKED: 'Gesperrt (Upgrade-Angebot)', HIDDEN: 'Ausgeblendet' },
  reason: {
    ROLE: 'Deine Kontorolle enthält das nicht.',
    PLAN_LOCKED: 'Dein Tarif enthält das nicht.',
    PLAN_HIDDEN: 'In deinem Tarif nicht verfügbar.',
    PLATFORM_CLOSED: 'Derzeit abgeschaltet.',
  },
  locked: {
    navHint: 'In deinem Tarif gesperrt',
    title: '{feature} ist in deinem Tarif gesperrt',
    description:
      'Wechsle den Tarif, um Neues zu starten. Was du schon erstellt hast, kannst du weiter öffnen und verwalten.',
    upgrade: 'Tarife ansehen und wechseln',
    dialogTitle: 'Tarif wechseln, um {feature} zu nutzen',
    later: 'Nicht jetzt',
  },
  hidden: {
    keepTitle: 'Du kannst in {feature} nichts Neues starten',
    keepDescription:
      'Was du schon erstellt hast, bleibt hier: Du kannst es öffnen, herunterladen, zurückziehen und löschen.',
    pageTitle: 'Diese Seite ist nicht verfügbar',
    pageDescription: '{feature} ist für dieses Konto nicht verfügbar.',
    back: 'Zurück zur Übersicht',
  },
  unknown: {
    title: 'Dein Zugriff konnte nicht geprüft werden',
    description: 'Versuche es gleich noch einmal. Nichts wurde geändert.',
  },
  plan: {
    included: 'enthalten',
    notIncluded: 'nicht enthalten',
    threadsUnlimited: 'unbegrenzt',
    threadsNone: 'nicht enthalten',
    threadsPerMonth: '{count} pro Monat',
    threadsTotal: '{total} insgesamt',
    threadsPerMonthAndTotal: '{count} pro Monat, {total} insgesamt',
  },
  usage: {
    title: 'Produktfunktionen',
    liveMinutes: '{used} von {total} Gratisminuten in diesem Monat genutzt',
    jobsOfLimit: '{used} von {limit} Videos in diesem Monat',
    jobsUnlimited: '{used} Videos in diesem Monat, ohne Monatslimit',
    threadsOfLimit: '{used} von {limit} Threads in diesem Monat',
    threadsOfTotal: '{used} von {limit} Threads insgesamt',
    threadsUnlimited: '{used} Threads, ohne Limit',
    locked: 'In deinem Tarif gesperrt: Tarife ansehen',
    unavailable: 'Konnte nicht geladen werden. Versuche es später.',
    manageLive: 'Frühere Live-Sitzungen verwalten',
    manageHighlights: 'Früher erstellte Clips verwalten',
  },
  threads: {
    revisionUnavailable:
      'Eine neue Version zu erstellen ist für dein Konto nicht verfügbar, daher kann dieser Vorschlag nicht übernommen werden. Du kannst ihn weiterhin ablehnen.',
  },
  chat: {
    localOnlyPicker:
      'Diese Unterhaltung ist nur lokal, daher werden nur Modelle auf diesem Server angeboten.',
  },
  admin: {
    planSection: 'Produktfunktionen',
    planSectionHelp:
      'Aktiv, gesperrt mit Upgrade-Angebot oder ausgeblendet. Auch die Rolle muss es erlauben; Administratoren dürfen immer.',
    threadsPerMonth: 'Threads pro Monat',
    threadsLifetime: 'Threads insgesamt (gesamte Kontolaufzeit)',
    threadsHelp:
      'Nur diese beiden Zahlen begrenzen das Erstellen von Threads. Leer heißt ohne Obergrenze, 0 heißt keine.',
    noCap: 'Keine Obergrenze',
    threadAllowanceInvalid: 'Gib eine ganze Zahl von 0 bis 100000 ein oder lass das Feld leer.',
    byPlanTitle: 'Zugriff nach Tarif',
    byPlanHelp:
      'Was jeder aktive Tarif bietet. Bereits Erstelltes bleibt für die Nutzer verwaltbar.',
    needsPlanPermission:
      'Den Tarifzugriff zu ändern erfordert die Berechtigung zur Tarifverwaltung.',
    loadError: 'Diese Liste konnte nicht geladen werden.',
    planSaved: 'Tarifzugriff gespeichert.',
    planSaveError: 'Der Tarifzugriff konnte nicht gespeichert werden.',
    ownLimits: 'Hat unten eigene Limits',
    sharedLimits: 'Nutzt die Standardlimits',
    addLimits: 'Eigene Limits hinzufügen',
    stateFor: '{feature} im Tarif {plan}',
    byRoleTitle: 'Zugriff nach Rolle',
    byRoleHelp:
      'Nur Anzeige. Rolle und Tarif müssen die Funktion erlauben; ändern kannst du das im Rolleneditor.',
    needsRolePermission: 'Rollen anzusehen erfordert die Berechtigung zur Rechteverwaltung.',
    alwaysAllowed: 'Immer erlaubt',
    roleAllowed: 'Erlaubt',
    roleDenied: 'Nicht erlaubt',
  },
  lookup: {
    title: 'Einen Nutzer nachschlagen',
    help: 'Füge die Nutzer-ID von der Nutzerseite ein.',
    userId: 'Nutzer-ID',
    search: 'Nachschlagen',
    invalidId: 'Eine Nutzer-ID enthält nur Buchstaben, Zahlen, Bindestriche und Unterstriche.',
    error: 'Die Nutzung konnte nicht geladen werden. Prüfe die Nutzer-ID.',
    planUnknown: 'Der Kontodienst konnte den Tarif nicht nennen, daher fehlen die Tarifzahlen.',
    unknown: 'Unbekannt',
    allowed: 'Erlaubt',
    denied: 'Nicht erlaubt',
    minutes: '{count} Min.',
    months: 'Letzte Monate',
    monthRow: '{month}: {free} Gratisminuten, {paid} bezahlte Minuten',
    recentJobs: 'Letzte Aufträge',
    jobRow: '{id}: {status}, {charged} berechnet',
    fields: {
      plan: 'Tarif',
      access: 'Zugriff',
      freeMinutesPerMonth: 'Gratisminuten pro Monat',
      paidPerMinute: 'Preis je bezahlter Minute',
      recordedVideoMax: 'Längstes aufgezeichnetes Video',
      concurrentSessions: 'Gleichzeitige Sitzungen',
      openSessions: 'Jetzt offene Sitzungen',
      chargedThisMonth: 'Berechnet in {month}',
      jobsThisMonth: 'Videos in diesem Monat',
      jobsDay: 'Videos in den letzten 24 Stunden',
      activeJobs: 'Laufende Aufträge',
      probesToday: 'Quellenprüfungen heute',
      storedClips: 'Gespeicherte Clips',
      platformCost: 'Plattformkosten in diesem Monat',
    },
  },
  liveAdmin: {
    planLimitsHelp:
      'Die letzten zwei Felder je Tarif sind optional: Leer gelten die plattformweiten Werte unten.',
    planRecordedVideo: 'Längstes aufgezeichnetes Video (Minuten)',
    planConcurrentSessions: 'Gleichzeitige Live-Sitzungen',
    platformValue: 'Plattformwert',
    recordedVideoMax: 'Längstes aufgezeichnetes Video, plattformweit (Minuten, 0 = aus)',
    visionBilling: 'Abrechnung der Bildanalyse',
    visionActualCost: 'Tatsächliche Kosten berechnen',
    visionIncluded: 'Im Minutenpreis enthalten',
    twitchClientId: 'Twitch-Client-ID',
    twitchHelp: 'Nur Buchstaben und Zahlen. Leer gilt der auf dem Server gesetzte Wert.',
    contextTitle: 'Recherchierte Kontextkarte',
    contextHelp: 'ClawAI bezahlt diese Modellaufrufe, daher werden die Budgets hier gesetzt.',
    contextEnabled: 'Kontextkarte anzeigen',
    context: {
      maxKeywords: 'Stichwörter ({min} bis {max})',
      maxQueries: 'Suchanfragen ({min} bis {max})',
      researchDepth: 'Recherchetiefe ({min} bis {max})',
      refreshSeconds: 'Aktualisieren alle, Sekunden ({min} bis {max})',
      minTranscriptChars: 'Transkriptzeichen vor der ersten Karte ({min} bis {max})',
    },
    conflictTitle: 'Jemand hat zuerst eine neuere Version gespeichert',
    conflictDescription:
      'Deine Änderungen sind noch da, wurden aber nicht gespeichert. Notiere sie und lade dann die neueste Version.',
    reload: 'Neueste Version laden',
  },
  highlightAdmin: {
    freeAndProbesTitle: 'Gratisaufträge und Quellenprüfungen',
    rollbackWarning:
      'Leer gilt der grau gezeigte Serverstandard. Setze diese Werte erst, wenn der Server nicht mehr zurückgesetzt werden muss: Ein älterer Server lehnt Versionen damit ab.',
    freeDailyBudget: 'Plattformausgaben für Gratisaufträge pro Tag (USD)',
    probesPerDay: 'Quellenprüfungen je Nutzer pro Tag',
    freeCostToday: 'Plattformkosten der Gratisaufträge heute',
  },
  youtubeSetup: {
    notConfigured: 'Nicht eingerichtet: Google-Client-ID und -Geheimnis fehlen noch',
    configuredOff: 'Eingerichtet, abgeschaltet',
    ready: 'Eingerichtet und eingeschaltet',
    missingEncryption:
      'Der Server hat keinen Verschlüsselungsschlüssel, daher kann kein Geheimnis gespeichert werden.',
    missingClientId: 'Die OAuth-Client-ID fehlt.',
    missingSecret: 'Das Client-Geheimnis fehlt oder muss neu eingegeben werden.',
    missingRedirect:
      'Die Serveradresse hat sich geändert: Speichere die App erneut und aktualisiere die Weiterleitungsadresse bei Google.',
    policyUploadsOff:
      'In der Richtlinie oben sind Uploads noch aus: Aktiviere YouTube-Uploads, sobald die App bereit ist.',
    stepsTitle: 'Einrichtung in Google Cloud',
    step1:
      'Erstelle oder wähle ein Projekt in der Google-Cloud-Konsole und aktiviere die YouTube Data API v3.',
    step2:
      'Richte den OAuth-Zustimmungsbildschirm ein und füge die beiden Bereiche youtube.upload und youtube.readonly hinzu.',
    step3: 'Erstelle einen OAuth-Client vom Typ Webanwendung.',
    step4: 'Trage die unten gezeigte Weiterleitungsadresse als autorisierten Redirect-URI ein.',
    step5: 'Füge hier Client-ID und Geheimnis ein, schalte die App ein und speichere.',
    step6:
      'Aktiviere YouTube-Uploads in der Richtlinie. Google muss die App eventuell prüfen, bevor viele Nutzer sie verbinden können.',
  },
  rbac: {
    signOutWarning:
      'Eine neue Rolle zu speichern meldet diesen Nutzer auf allen Geräten ab. Danach meldet er sich mit den neuen Rechten an.',
    rolePickerUnavailable: 'Rollen zu ändern erfordert die Berechtigung zur Rechteverwaltung.',
    changeRoleTitle: 'Rolle von {user} ändern?',
    changeRoleConfirm: 'Rolle ändern',
    copyFromUser: 'Von der Rolle User kopieren',
  },
  longContext: {
    title: 'Preis für lange Prompts',
    help: 'Ist ein Prompt länger als die Schwelle, wird die ganze Anfrage zu diesen Sätzen berechnet. Leer bedeutet kein eigener Preis.',
    threshold: 'Schwelle (Prompt-Tokens)',
    input: 'Eingabe je Million Tokens (USD)',
    cachedInput: 'Zwischengespeicherte Eingabe je Million (USD, optional)',
    output: 'Ausgabe je Million Tokens (USD)',
    thresholdInvalid: 'Gib eine ganze Zahl von Tokens ab 1 ein.',
    allThree: 'Ein Preis für lange Prompts braucht Schwelle, Eingabe- und Ausgabesatz.',
  },
  errors: {
    FEATURE_NOT_PERMITTED: 'Deine Kontorolle erlaubt das nicht.',
    FEATURE_NOT_IN_PLAN: 'Dein Tarif enthält das nicht. Wechsle den Tarif, um es zu nutzen.',
    FEATURE_PLATFORM_CLOSED: 'Diese Funktion ist derzeit abgeschaltet.',
    FEATURE_ACCESS_UNAVAILABLE:
      'Dein Zugriff konnte gerade nicht geprüft werden. Versuche es gleich noch einmal.',
    sessionDetached: 'KI-Analyse beendet',
    LIVE_SESSION_LIMIT:
      'Du hast bereits die höchste Zahl gleichzeitiger Live-Sitzungen deines Tarifs. Schließe eine und versuche es erneut.',
    ROLE_NOT_ASSIGNABLE: 'Diese Rolle kann nicht an Nutzer vergeben werden.',
    ROLE_HAS_USERS: 'Nutzer haben diese Rolle noch. Gib ihnen zuerst eine andere.',
    ROLE_SLUG_TAKEN: 'Eine andere Rolle verwendet diesen Kurznamen bereits.',
    ROLE_SYSTEM_PROTECTED: 'Eine eingebaute Rolle kann so nicht geändert werden.',
    ROLE_ADMIN_LOCKOUT:
      'Danach könnte niemand mehr Rollen verwalten, daher wurde die Änderung abgelehnt.',
  },
};
