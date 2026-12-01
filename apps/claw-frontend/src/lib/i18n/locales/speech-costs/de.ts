import type { SpeechCostsLocaleTranslation } from '@/types/speech-cost-i18n.types';

export const speechCostsDe: SpeechCostsLocaleTranslation = {
  nav: { adminSpeechCosts: 'Sprachkosten' },
  title: 'Kosten für Spracherkennung',
  description:
    'Was die Plattform für Spracherkennung bezahlt hat, ohne es einem Nutzer zu berechnen. Audio aus Live Intelligence und Highlight Studio wird auf deren eigenen Admin-Seiten gezählt, außer wenn die Antwort dort nie ankam.',
  periodLabel: 'Zeitraum',
  periodDays: 'Letzte {days} Tage',
  periodNote: 'Die Tage werden in UTC gezählt.',
  loading: 'Kosten werden geladen…',
  error: 'Die Kosten konnten nicht geladen werden.',
  empty: 'In diesem Zeitraum gibt es keine Plattformkosten für Spracherkennung.',
  help: 'Abgeschnitten, blockiert, Antwort nie angekommen und sonstige Fehler ergeben zusammen alle Aufrufe. Ein geschätzter Aufruf hat nie geantwortet: Seine Kosten sind der höchstmögliche Betrag, und er zählt zusätzlich in einer dieser Spalten.',
  totals: {
    cost: 'Plattformkosten',
    calls: 'Aufrufe',
    failed: 'Sonstige Fehler',
    cutOff: 'Abgeschnitten',
    blocked: 'Blockiert',
    undelivered: 'Antwort nie angekommen',
    estimated: 'Geschätzt',
    estimatedCost: '{cost} der Summe sind geschätzt',
    unknownCalls: 'Aufrufe ohne bekannte Kosten: {count}',
  },
  tables: {
    byDay: 'Nach Tag',
    bySource: 'Nach Quelle',
    byProvider: 'Nach Anbieter',
    byModel: 'Nach Modell',
    day: 'Tag',
    source: 'Quelle',
    provider: 'Anbieter',
    model: 'Anbieter und Modell',
  },
  sources: {
    TRANSCRIPTION: 'Uploads und Videoton',
    TRANSCRIPTION_READ: 'Medienauslesungen',
    LIVE_INTELLIGENCE: 'Live Intelligence',
    HIGHLIGHT_STUDIO: 'Highlight Studio',
    RESEARCH_MEDIA: 'Recherche-Aufnahmen',
  },
};
