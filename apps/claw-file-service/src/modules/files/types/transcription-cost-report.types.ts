// The admin report of platform speech-to-text costs. No user, file or text: the table holds none.

/** One group of rows as the database sums them (UTC day). */
export interface TranscriptionCostGroup {
  day: string;
  surface: string;
  provider: string;
  model: string;
  reason: string;
  estimated: boolean;
  calls: number;
  /** Sum of the known costs only. */
  costMicroUsd: bigint;
  unknownCostCalls: number;
  audioSeconds: number;
}

export interface TranscriptionCostTotals {
  calls: number;
  /** Known and estimated costs, in integer micro-USD. Unknown costs are counted, never summed. */
  costMicroUsd: number;
  unknownCostCalls: number;
  audioSeconds: number;
  failedCalls: number;
  cutOffCalls: number;
  blockedCalls: number;
  undeliveredCalls: number;
  /** Calls that never answered, counted again here across the outcome columns. */
  estimatedCalls: number;
  estimatedCostMicroUsd: number;
}

export type TranscriptionCostOutcomeField =
  'failedCalls' | 'cutOffCalls' | 'blockedCalls' | 'undeliveredCalls';

export type TranscriptionCostByDay = TranscriptionCostTotals & { day: string };
export type TranscriptionCostByProvider = TranscriptionCostTotals & { provider: string };
export type TranscriptionCostByModel = TranscriptionCostTotals & {
  provider: string;
  model: string;
};
export type TranscriptionCostBySource = TranscriptionCostTotals & { source: string };

/** `GET /files/admin/transcription-costs` 200 body. */
export interface TranscriptionCostReport {
  days: number;
  /** The first UTC instant counted. */
  since: string;
  totals: TranscriptionCostTotals;
  byDay: TranscriptionCostByDay[];
  byProvider: TranscriptionCostByProvider[];
  byModel: TranscriptionCostByModel[];
  bySource: TranscriptionCostBySource[];
}
