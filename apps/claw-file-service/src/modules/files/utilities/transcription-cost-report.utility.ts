import {
  TRANSCRIPTION_COST_OUTCOME_BY_REASON,
  TRANSCRIPTION_COST_REPORT_MS_PER_DAY,
} from '../constants/transcription-cost-report.constants';
import {
  type TranscriptionCostGroup,
  type TranscriptionCostReport,
  type TranscriptionCostTotals,
} from '../types/transcription-cost-report.types';

/** UTC midnight such that today is the last of `days` days. */
export function transcriptionCostWindowStart(days: number, now: Date): Date {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return new Date(today - (days - 1) * TRANSCRIPTION_COST_REPORT_MS_PER_DAY);
}

function emptyTotals(): TranscriptionCostTotals {
  return {
    calls: 0,
    costMicroUsd: 0,
    unknownCostCalls: 0,
    audioSeconds: 0,
    failedCalls: 0,
    cutOffCalls: 0,
    blockedCalls: 0,
    undeliveredCalls: 0,
    estimatedCalls: 0,
    estimatedCostMicroUsd: 0,
  };
}

function add(totals: TranscriptionCostTotals, group: TranscriptionCostGroup): void {
  // Micro-USD sums stay far below 2^53 (about 9 billion dollars).
  const cost = Number(group.costMicroUsd);
  totals.calls += group.calls;
  totals.costMicroUsd += cost;
  totals.unknownCostCalls += group.unknownCostCalls;
  totals.audioSeconds += group.audioSeconds;
  totals[TRANSCRIPTION_COST_OUTCOME_BY_REASON[group.reason] ?? 'failedCalls'] += group.calls;
  if (group.estimated) {
    totals.estimatedCalls += group.calls;
    totals.estimatedCostMicroUsd += cost;
  }
}

/** One totals row per distinct label, in the order the groups arrive. */
function totalBy<L extends Record<string, string>>(
  groups: readonly TranscriptionCostGroup[],
  labelOf: (group: TranscriptionCostGroup) => L,
): (L & TranscriptionCostTotals)[] {
  const rows = new Map<string, L & TranscriptionCostTotals>();
  for (const group of groups) {
    const label = labelOf(group);
    const key = JSON.stringify(Object.values(label));
    const row = rows.get(key) ?? { ...label, ...emptyTotals() };
    add(row, group);
    rows.set(key, row);
  }
  return [...rows.values()];
}

function dearestFirst(a: TranscriptionCostTotals, b: TranscriptionCostTotals): number {
  return b.costMicroUsd - a.costMicroUsd || b.calls - a.calls;
}

export function buildTranscriptionCostReport(
  groups: readonly TranscriptionCostGroup[],
  days: number,
  since: Date,
): TranscriptionCostReport {
  const totals = emptyTotals();
  for (const group of groups) {
    add(totals, group);
  }
  return {
    days,
    since: since.toISOString(),
    totals,
    byDay: totalBy(groups, ({ day }) => ({ day })).sort((a, b) => b.day.localeCompare(a.day)),
    byProvider: totalBy(groups, ({ provider }) => ({ provider })).sort(dearestFirst),
    byModel: totalBy(groups, ({ provider, model }) => ({ provider, model })).sort(dearestFirst),
    bySource: totalBy(groups, ({ surface }) => ({ source: surface })).sort(dearestFirst),
  };
}
