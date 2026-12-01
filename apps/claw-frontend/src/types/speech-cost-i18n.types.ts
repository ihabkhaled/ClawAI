/**
 * The `speechCosts` namespace (`lib/i18n/locales/speech-costs/<locale>.ts`). One file per locale,
 * so a missing key is a type error.
 */
export type SpeechCostsLocaleTranslation = {
  nav: { adminSpeechCosts: string };
  title: string;
  description: string;
  periodLabel: string;
  periodDays: string;
  periodNote: string;
  loading: string;
  error: string;
  empty: string;
  help: string;
  totals: {
    cost: string;
    calls: string;
    failed: string;
    cutOff: string;
    blocked: string;
    undelivered: string;
    estimated: string;
    estimatedCost: string;
    unknownCalls: string;
  };
  tables: {
    byDay: string;
    bySource: string;
    byProvider: string;
    byModel: string;
    day: string;
    source: string;
    provider: string;
    model: string;
  };
  sources: {
    TRANSCRIPTION: string;
    TRANSCRIPTION_READ: string;
    LIVE_INTELLIGENCE: string;
    HIGHLIGHT_STUDIO: string;
    RESEARCH_MEDIA: string;
  };
};
