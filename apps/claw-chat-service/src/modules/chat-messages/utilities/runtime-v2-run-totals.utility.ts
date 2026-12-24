import { RUNTIME_V2_TOTALS_MIN_STEPS } from '../constants/runtime-v2-run-totals.constants';
import {
  runtimeV2RunTotalsMetadataSchema,
  runtimeV2StepRecordSchema,
} from '../dto/runtime-v2-run-totals.dto';
import type {
  RuntimeV2RunTotals,
  RuntimeV2RunTotalsMetadata,
  RuntimeV2StepUsage,
} from '../types/runtime-v2-run-totals.types';

function cleanCount(value: number | undefined): number {
  return value !== undefined && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}

/**
 * One model call as the record that is stored: `[input, output, cached]`.
 * A call that reported nothing is still a step, with no tokens; an unclean
 * number is a defect upstream and is read as none rather than rounded.
 */
export function stepRecordOf(usage: RuntimeV2StepUsage): string {
  return JSON.stringify([
    cleanCount(usage.inputTokens),
    cleanCount(usage.outputTokens),
    cleanCount(usage.cachedPromptTokens),
  ]);
}

/** Adds up the stored records; one that is not three clean counts is skipped. */
export function totalsFromStepRecords(records: readonly string[]): RuntimeV2RunTotals | null {
  const totals: RuntimeV2RunTotals = {
    steps: 0,
    inputTokens: 0,
    outputTokens: 0,
    cachedInputTokens: 0,
  };
  for (const record of records) {
    const parsed = parseRecord(record);
    if (parsed === null) continue;
    totals.steps += 1;
    totals.inputTokens += parsed[0];
    totals.outputTokens += parsed[1];
    totals.cachedInputTokens += parsed[2];
  }
  return totals.steps === 0 ? null : totals;
}

function parseRecord(record: string): [number, number, number] | null {
  try {
    const parsed = runtimeV2StepRecordSchema.safeParse(JSON.parse(record));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/**
 * The totals as answer metadata: nothing for a run of one step, whose last step
 * already is the whole run, so an ordinary answer is stored exactly as before.
 */
export function runTotalsMetadata(totals: RuntimeV2RunTotals | null): {
  runTotals?: RuntimeV2RunTotalsMetadata;
} {
  if (totals === null || totals.steps < RUNTIME_V2_TOTALS_MIN_STEPS) return {};
  const parsed = runtimeV2RunTotalsMetadataSchema.safeParse({
    steps: totals.steps,
    inputTokens: totals.inputTokens,
    outputTokens: totals.outputTokens,
    ...(totals.cachedInputTokens > 0 ? { cachedInputTokens: totals.cachedInputTokens } : {}),
  });
  return parsed.success ? { runTotals: parsed.data } : {};
}
