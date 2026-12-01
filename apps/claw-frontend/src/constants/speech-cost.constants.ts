import type { SpeechCostTotals } from '@/types/speech-cost.types';

export const SPEECH_COST_API_PATH = '/files/admin/transcription-costs';
export const SPEECH_COST_DAY_OPTIONS: readonly number[] = [7, 30, 90];
export const SPEECH_COST_DEFAULT_DAYS = 30;

/** The count columns of every breakdown, after the label and the cost. */
export const SPEECH_COST_COUNT_COLUMNS: ReadonlyArray<{
  field: keyof SpeechCostTotals;
  labelKey: string;
}> = [
  { field: 'calls', labelKey: 'speechCosts.totals.calls' },
  { field: 'cutOffCalls', labelKey: 'speechCosts.totals.cutOff' },
  { field: 'blockedCalls', labelKey: 'speechCosts.totals.blocked' },
  { field: 'undeliveredCalls', labelKey: 'speechCosts.totals.undelivered' },
  { field: 'failedCalls', labelKey: 'speechCosts.totals.failed' },
  { field: 'estimatedCalls', labelKey: 'speechCosts.totals.estimated' },
];

/** The sources file-service stores (`surface`) that have a name here; any other shows as stored. */
export const SPEECH_COST_SOURCE_LABEL_KEYS: Readonly<Partial<Record<string, string>>> = {
  TRANSCRIPTION: 'speechCosts.sources.TRANSCRIPTION',
  TRANSCRIPTION_READ: 'speechCosts.sources.TRANSCRIPTION_READ',
  LIVE_INTELLIGENCE: 'speechCosts.sources.LIVE_INTELLIGENCE',
  HIGHLIGHT_STUDIO: 'speechCosts.sources.HIGHLIGHT_STUDIO',
  RESEARCH_MEDIA: 'speechCosts.sources.RESEARCH_MEDIA',
};
