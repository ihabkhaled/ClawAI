import type { DeepResearchLocaleTranslation } from '@/types/deep-research-i18n.types';

export const deepResearchDe: DeepResearchLocaleTranslation = {
  title: 'Tiefenrecherche',
  description:
    'Ein langer Rechercheauftrag im Hintergrund: viele Suchen, viele Seiten, eine Quellensammlung.',
  composerLink: 'Tiefenrecherche (im Hintergrund)',
  form: {
    title: 'Auftrag starten',
    topic: 'Was soll recherchiert werden?',
    topicPlaceholder: 'Zum Beispiel: Wie Lithium aus alten Autobatterien zurückgewonnen wird',
    questions: 'Unterfragen (optional)',
    questionsHint: 'Eine pro Zeile, höchstens 20.',
    maxQueries: 'Suchen (höchstens {max})',
    start: 'Recherche starten',
    starting: 'Wird gestartet…',
  },
  cost: {
    who: 'ClawAI bezahlt die Suchanbieter, dir wird kein Geld berechnet. Suchen und Seitenabrufe eines Auftrags zählen wie bei der Recherche im Chat auf das Kontingent deines Tarifs für Websuchen und Seitenabrufe. Eine Suche kann mehrfach zählen.',
    limits:
      'Dieser Auftrag darf bis zu {queries} Suchen ausführen, bis zu {pages} Seiten öffnen und bis zu {minutes} Minuten laufen.',
    spendStop:
      'Er kann auch früher am Ausgabenlimit eines Auftrags enden, bevor alle Suchen genutzt sind.',
    usedThisMonth: 'Aufträge diesen Monat: {used} von {monthly}.',
  },
  jobs: {
    title: 'Deine Aufträge',
    emptyTitle: 'Noch keine Aufträge',
    emptyDescription:
      'Hier erscheinen die von dir gestarteten Aufträge. Ergebnisse bleiben 30 Tage erhalten.',
  },
  status: {
    queued: 'Wartet',
    running: 'Läuft',
    completed: 'Abgeschlossen',
    cancelled: 'Abgebrochen',
    failed: 'Fehlgeschlagen',
  },
  stop: {
    queryCap: 'Beim Suchlimit beendet.',
    timeCap: 'Beim Zeitlimit beendet.',
    costCap: 'Beim Ausgabenlimit beendet.',
    pageCap: 'Beim Seitenlimit beendet.',
    saturated: 'Beendet, weil neue Suchen nichts Neues fanden.',
    noNewQueries: 'Beendet, weil es keine neuen Suchen mehr gab.',
    providersUnavailable: 'Beendet, weil die Suchanbieter nicht mehr antworteten.',
    noSearchProvider: 'Für Hintergrundrecherche ist kein Suchanbieter verfügbar.',
    allowanceUsed: 'Beendet, weil dein Kontingent für Suchen oder Seitenabrufe aufgebraucht ist.',
    cancelledByUser: 'Von dir abgebrochen.',
    featureOff: 'Die Hintergrundrecherche wurde abgeschaltet.',
    planChanged: 'Dein Tarif erlaubt keine Hintergrundrecherche mehr.',
    tooManyRestarts: 'Der Auftrag wurde zu oft unterbrochen.',
    internalError: 'Wegen eines internen Fehlers beendet.',
  },
  refusal: {
    switchedOff: 'Die Hintergrundrecherche ist abgeschaltet.',
    notOnPlan: 'Dein Tarif enthält keine Hintergrundrecherche.',
    planUnreadable: 'Dein Tarif konnte nicht geprüft werden. Versuche es gleich noch einmal.',
    alreadyRunning: 'Du hast bereits einen laufenden Auftrag. Warte oder brich ihn ab.',
    queueFull: 'Gerade warten zu viele Aufträge. Versuche es später.',
    dailyLimit: 'Das Tageslimit der Plattform ist erreicht. Versuche es morgen.',
    tooManyStarts: 'Du hast heute zu viele Aufträge gestartet. Versuche es morgen.',
    platformBudget: 'Das Monatsbudget der Plattform für Hintergrundrecherche ist aufgebraucht.',
    userBudget: 'Dein Recherchebudget für diesen Monat ist aufgebraucht.',
  },
  progress: {
    label: 'Erledigte Suchen',
    searches: 'Suchen: {used} von {max}',
    pages: 'Gelesene Seiten: {read} (Limit {max})',
    sources: 'Gefundene Quellen: {count}',
    failed: 'Fehlgeschlagene Suchen: {count}',
    waiting: 'Wartet bis {time} auf die Suchanbieter.',
  },
  actions: {
    view: 'Ergebnis anzeigen',
    cancel: 'Auftrag abbrechen',
    cancelling: 'Wird abgebrochen…',
    useInChat: 'In neuem Chat verwenden',
    openingChat: 'Chat wird geöffnet…',
  },
  result: {
    title: 'Quellen',
    chatHint:
      'Ein neuer Chat merkt sich diese Quellen 24 Stunden lang. Schalte dort die Websuche ein: Jede Recherche-Antwort kann bis zu 3 passende nutzen und verwendet bereits gelesene Seiten erneut.',
  },
  report: {
    title: 'Bericht',
    note: 'Von einer KI aus den folgenden Quellen geschrieben. Prüfe Wichtiges dort nach.',
    writing: 'Der Bericht wird geschrieben…',
    unavailable: 'Der Bericht konnte nicht geschrieben werden. Die Quellen stehen unten.',
    sources: 'Im Bericht verwendete Quellen',
  },
  errors: {
    start: 'Der Auftrag konnte nicht gestartet werden. Versuche es erneut.',
    cancel: 'Der Auftrag konnte nicht abgebrochen werden. Versuche es erneut.',
    attach: 'Der Chat mit diesen Quellen konnte nicht geöffnet werden. Versuche es erneut.',
    load: 'Die Hintergrundrecherche konnte nicht geladen werden.',
  },
  admin: {
    title: 'Hintergrundrecherche',
    description:
      'Grenzen für Tiefenrecherche-Aufträge: wie viele gleichzeitig laufen, wie groß jeder sein darf und das Monatsbudget. Die monatliche Auftragszahl und der Preis je Tarif stehen unter Admin, Tarife.',
    usage:
      'Laufend: {active}. Wartend: {queued}. Heute gestartet: {today}. Geschätzte Kosten diesen Monat: {cost}.',
    concurrent: 'Gleichzeitige Aufträge (Plattform)',
    queued: 'Höchstzahl wartender Aufträge',
    perUser: 'Aktive Aufträge pro Nutzer',
    daily: 'Aufträge pro Tag (Plattform)',
    maxQueries: 'Suchen pro Auftrag',
    maxPages: 'Seiten pro Auftrag',
    maxMinutes: 'Minuten pro Auftrag',
    interval: 'Millisekunden zwischen Suchen',
    budget: 'Monatsbudget in USD (Plattform)',
    budgetHint:
      'Budgets nutzen deine geschätzten Preise unten. Leer heißt ohne Geldlimit. Suchen gehen nur an Erweiterungsanbieter; SerpAPI wird nie genutzt.',
    plans: 'Tarife',
    plansHint:
      'Optionale Größengrenzen für einen Tarif. Ein Tarif ohne Zeile nutzt die Plattformgrenzen oben.',
    addPlan: 'Tarif hinzufügen',
    removePlan: '{plan} entfernen',
    maxCost: 'Ausgaben pro Auftrag in USD (optional)',
    saved: 'Gespeichert.',
    saveFailed: 'Die Änderung konnte nicht gespeichert werden. Versuche es erneut.',
    invalid: 'Prüfe die Zahlen.',
    loadFailed: 'Die Einstellungen der Hintergrundrecherche konnten nicht geladen werden.',
  },
};
