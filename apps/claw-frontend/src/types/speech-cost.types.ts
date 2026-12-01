/** file-service `GET /files/admin/transcription-costs`. Money is integer micro-USD. */
export type SpeechCostTotals = {
  calls: number;
  costMicroUsd: number;
  unknownCostCalls: number;
  audioSeconds: number;
  failedCalls: number;
  cutOffCalls: number;
  blockedCalls: number;
  undeliveredCalls: number;
  /** Counted again across the four outcome counts above. */
  estimatedCalls: number;
  estimatedCostMicroUsd: number;
};

export type SpeechCostReport = {
  days: number;
  since: string;
  totals: SpeechCostTotals;
  byDay: (SpeechCostTotals & { day: string })[];
  byProvider: (SpeechCostTotals & { provider: string })[];
  byModel: (SpeechCostTotals & { provider: string; model: string })[];
  bySource: (SpeechCostTotals & { source: string })[];
};

export type SpeechCostTranslate = (key: string, params?: Record<string, string | number>) => string;

export type SpeechCostCard = {
  id: string;
  label: string;
  value: string;
  notes: string[];
};

export type SpeechCostTableRow = {
  key: string;
  label: string;
  /** A provider or model id: shown left to right in every language. */
  isTechnical: boolean;
  /** The cells after the label, in column order. */
  cells: string[];
};

export type SpeechCostTableView = {
  id: string;
  title: string;
  labelHeading: string;
  columns: string[];
  rows: SpeechCostTableRow[];
};

export type UseAdminSpeechCostsResult = {
  t: SpeechCostTranslate;
  days: number;
  setDays: (days: number) => void;
  cards: SpeechCostCard[];
  tables: SpeechCostTableView[];
  isEmpty: boolean;
  isLoading: boolean;
  isError: boolean;
  retry: () => void;
};

export type SpeechCostTotalsProps = { cards: SpeechCostCard[] };
export type SpeechCostTableProps = { table: SpeechCostTableView };
