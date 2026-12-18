import type { ResearchCatalogToolsTranslation } from '@/types/research-catalog-tools-i18n.types';

export const researchCatalogToolsDe: ResearchCatalogToolsTranslation = {
  importer: {
    title: 'Prüfergebnisse importieren',
    hint: 'Fügen Sie die Ergebnisse des Prüfwerkzeugs ein oder wählen Sie eine Datei: ein JSON-Objekt pro Zeile oder ein Dokument mit einer Liste "sites". Bis zu 500 Websites. Der Inhalt wird per Sicherheitsscan geprüft, bevor etwas gelesen oder gespeichert wird, und der Import wird im Audit-Log festgehalten.',
    pasteLabel: 'Ergebnisse',
    pastePlaceholder: '{"domain":"example.com","verdict":"READ_FEED"}',
    fileLabel: 'Oder eine Datei wählen',
    preview: 'Vorschau',
    importNow: 'Importieren',
    clear: 'Leeren',
    working: 'Wird geprüft…',
    summary: '{count} Websites geprüft: {known} sind im Katalog, {unknown} nicht.',
    errorsFound:
      '{count} Zeilen haben ein Problem. Beheben Sie sie und zeigen Sie die Vorschau erneut an.',
    lineProblem: 'Zeile {line}: {problem}',
    nothingToRead: 'Es gibt noch nichts zu lesen.',
    done: '{updated} Websites aktualisiert. {unknown} waren nicht im Katalog und wurden ausgelassen.',
    unknownList: 'Nicht im Katalog: {domains}',
    problems: {
      INVALID_JSON: 'Diese Zeile ist kein gültiges JSON.',
      NOT_AN_OBJECT: 'Diese Zeile ist kein Website-Objekt.',
      DOMAIN_MISSING: 'Die Domain fehlt oder ist kein Domainname.',
      VERDICT_INVALID: 'Das Urteil fehlt oder ist dem Katalog unbekannt.',
      DUPLICATE_DOMAIN: 'Diese Domain steht schon in einer früheren Zeile.',
      TOO_MANY_LINES: 'Mehr als 500 Websites. Senden Sie den Rest in einem zweiten Import.',
    },
    failures: {
      REFUSED: 'Der Sicherheitsscan hat diesen Inhalt abgelehnt. Es wurde nichts gespeichert.',
      SCANNER_DOWN:
        'Der Sicherheitsscan konnte nicht antworten, daher wurde nichts gespeichert. Versuchen Sie es später erneut.',
      TOO_LARGE: 'Das ist zu groß. Teilen Sie es in kleinere Importe auf.',
      FAILED: 'Der Import ist fehlgeschlagen. Es wurde nichts gespeichert.',
    },
  },
  probeRun: {
    title: 'Den ganzen Katalog prüfen',
    description:
      'Der Worker besucht die am längsten nicht geprüften Websites, wenige gleichzeitig und höflich, und hält fest, was er lesen kann. Die Grenzen und die nächtliche Option stehen in den Einstellungen, Gruppe "Source catalogue".',
    countryLabel: 'Nur dieses Land (optional)',
    start: 'Prüfung starten',
    starting: 'Wird gestartet…',
    cancel: 'Prüfung abbrechen',
    progress: '{done} von {total} Websites besucht: {readable} lesbar, {failed} nicht lesbar.',
    noRuns: 'Es lief noch keine Prüfung.',
    startFailed:
      'Die Prüfung konnte nicht gestartet werden. Vielleicht läuft schon eine, oder keine Website passt.',
    nightly: 'Von der nächtlichen Prüfung gestartet',
    stopping: 'Hält nach dem aktuellen Stapel an…',
    statuses: {
      QUEUED: 'Wartet auf den Worker',
      RUNNING: 'Läuft',
      COMPLETED: 'Beendet',
      CANCELLED: 'Abgebrochen',
      FAILED: 'Fehlgeschlagen',
    },
  },
  block: {
    title: 'Vom gesamten Lesen ausgeschlossen',
    description:
      'Eine hier eingetragene Domain wird samt allen Subdomains sofort von jedem Reader abgelehnt. Nutzen Sie das für Löschanfragen. Ihre Katalogzeilen werden abgeschaltet und ihre gespeicherten Seiten entfernt.',
    domainLabel: 'Domain',
    reasonLabel: 'Grund',
    referenceLabel: 'Referenz der Anfrage (optional)',
    add: 'Diese Domain sperren',
    remove: 'Sperre aufheben',
    empty: 'Keine Domain ist gesperrt.',
    loadFailed: 'Die Sperrliste konnte nicht geladen werden.',
    exists: 'Diese Domain ist bereits gesperrt.',
    failed: 'Die Änderung wurde nicht gespeichert.',
    columns: {
      domain: 'Domain',
      reason: 'Grund',
      reference: 'Referenz',
      added: 'Hinzugefügt',
      actions: 'Aktionen',
    },
  },
};
