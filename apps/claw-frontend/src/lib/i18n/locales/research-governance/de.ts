import type { ResearchGovernanceLocaleTranslation } from '@/types/research-governance-i18n.types';

export const researchGovernanceDe: ResearchGovernanceLocaleTranslation = {
  title: 'Recherche-Budgets',
  description:
    'Wie tief die Recherche gehen darf, was jeder Tarif ausgeben darf, was sie gekostet hat und wie es den Suchanbietern geht.',
  loadFailed: 'Die Recherche-Einstellungen konnten nicht geladen werden.',
  saved: 'Gespeichert.',
  saving: 'Wird gespeichert…',
  saveSettings: 'Tiefe und Preise speichern',
  levelName: 'Stufe {level}',
  errors: {
    invalid:
      'Bitte die Zahlen prüfen. Eine tiefere Stufe darf nicht weniger Anfragen oder Seiten haben als die davor.',
    saveFailed: 'Die Änderung konnte nicht gespeichert werden. Bitte erneut versuchen.',
  },
  depth: {
    title: 'Tiefenstufen',
    description:
      'Was ein Recherchelauf je Stufe tun darf. Stufe 4 und 5 sind die tiefen Stufen: jeder solche Lauf zählt gegen die monatlichen Tiefenläufe des Tarifs.',
    level5: 'Stufe 5 erlauben',
    level5Hint:
      'Standardmäßig aus. Solange sie aus ist, läuft Stufe 5 für alle als Stufe 4, auch für Admins.',
    speech: 'Verlinkte Audio- und Videodateien transkribieren',
    speechHint:
      'Verlinkt jemand eine Audio- oder Videodatei, darf die Recherche sie per Spracherkennung lesen. Die Kosten trägt die Plattform, dem Nutzer wird nichts berechnet. Grenzen: 10 Minuten und 20 MB pro Datei, 0,15 $ pro Datei und 1 $ pro Tag für alle zusammen sowie die Minuten des Tarifs oben.',
    platformContent: 'Öffentliche Seiten bekannter Plattformen lesen',
    platformContentHint:
      'Verlinkt ein Nutzer eine öffentliche Seite einer unterstützten Plattform oder findet die Recherche eine, wird sie über den eigenen Adapter der Plattform gelesen. Aus: Diese Seiten werden wie jede andere Seite gelesen.',
    fallback: 'Tiefste Stufe für Tarife ohne eigene Grenzen',
    queries: 'Anfragen',
    pages: 'Seiten',
    reset: 'Eingebaute Stufen wiederherstellen',
  },
  prices: {
    title: 'Geschätzte Preise',
    description:
      'Ihre Schätzung, was ein Aufruf in US-Dollar kostet. Kostenangaben und Geldbudgets verwenden diese Werte; es sind keine Rechnungen der Anbieter. Leer bedeutet kostenlos.',
    search: 'Suchaufruf {provider} (USD)',
    platform: 'Aufruf einer Plattform-API (USD)',
    fetch: 'Seitenabruf (USD)',
    extract: 'Seitenextraktion (USD)',
    claimCheckDailyCap: 'Modell für den Quellenvergleich: Tageslimit der Plattform (USD, 0 = aus)',
  },
  plans: {
    title: 'Grenzen je Tarif',
    description:
      'Tiefste Stufe, Tiefenläufe je Nutzer und Monat sowie ein optionales monatliches Recherche-Budget je Nutzer. Ist das Budget verbraucht, gibt es bis zum nächsten Monat nur noch kurze Suchen. Eine Recherche-Nachricht kann je Runde einen Lauf nutzen.',
    maxDepth: 'Tiefste Stufe',
    deepRuns: 'Tiefenläufe pro Monat',
    mediaMinutes: 'Minuten verlinkter Medien pro Monat',
    budget: 'Monatsbudget (USD, leer = keines)',
    remove: 'Grenzen von {plan} entfernen',
    add: 'Tarif hinzufügen',
    empty: 'Noch kein Tarif hat eigene Grenzen.',
    needsPlanAccess: 'Zum Hinzufügen eines Tarifs ist das Recht zur Tarifverwaltung nötig.',
  },
  costs: {
    title: 'Recherche-Kosten',
    description:
      'Aufrufe mit Ergebnis und ihre geschätzten Kosten. Monate und Tage werden in UTC gezählt.',
    byUser: 'Nach Nutzer',
    byThread: 'Nach Thread',
    window: 'Zeitraum',
    lastDays: 'Tage: {days}',
    loadFailed: 'Die Recherche-Kosten konnten nicht geladen werden.',
    empty: 'In diesem Zeitraum gab es keine Recherche.',
    noPrices:
      'Es ist kein Preis hinterlegt, daher ist jede Schätzung null. Die Aufrufzahlen sind trotzdem exakt.',
    totals:
      'Läufe: {runs} · Tiefenläufe: {deepRuns} · Suchaufrufe: {searches} · Gelesene Seiten: {pages} · Geschätzte Kosten: {estimate}',
    owner: 'Nutzer {user}',
    jobRef: 'Hintergrundauftrag {ref}',
    col: {
      user: 'Nutzer',
      thread: 'Thread oder Auftrag',
      runs: 'Läufe',
      deepRuns: 'Tiefenläufe',
      searches: 'Suchaufrufe',
      pages: 'Seiten',
      estimate: 'Geschätzte Kosten',
    },
  },
  health: {
    title: 'Zustand der Suchanbieter',
    description:
      'Zählwerte seit dem letzten Start des Recherche-Dienstes. Den Verlauf zeigt das Recherche-Dashboard in Grafana.',
    refresh: 'Aktualisieren',
    loadFailed: 'Der Zustand der Anbieter konnte nicht geladen werden.',
    empty: 'Es ist kein Suchanbieter eingerichtet.',
    breakerOpen: 'Nach Fehlern pausiert',
    on: 'Aktiv',
    off: 'Aus',
    noCalls: 'Noch keine Aufrufe',
    col: {
      name: 'Anbieter',
      state: 'Zustand',
      ok: 'Erfolgreich',
      failed: 'Fehlgeschlagen',
      timeout: 'Zeitüberschreitung',
      skipped: 'Übersprungen',
      failureRate: 'Fehlerquote',
    },
  },
};
