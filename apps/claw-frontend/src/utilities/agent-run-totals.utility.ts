import type { AgentRunTotals } from '@/types/chat.types';

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

/** A run of one step has nothing to add: its last step is the whole run. */
// invariant(math): a sum over one step is that step; totals mean something from two on.
const MIN_STEPS_WITH_TOTALS = 2;

/**
 * `metadata.runtimeV2.runTotals`, or null when the message has none: an answer
 * stored before totals existed, a run of one step, or a stored value that is not
 * clean counts (a guess would be a wrong number on a billing-adjacent screen).
 */
export function readAgentRunTotals(
  metadata: Record<string, unknown> | null | undefined,
): AgentRunTotals | null {
  const record = asRecord(asRecord(metadata?.['runtimeV2'])?.['runTotals']);
  if (record === null) {
    return null;
  }
  const steps = record['steps'];
  const inputTokens = record['inputTokens'];
  const outputTokens = record['outputTokens'];
  if (
    !isCount(steps) ||
    steps < MIN_STEPS_WITH_TOTALS ||
    !isCount(inputTokens) ||
    !isCount(outputTokens)
  ) {
    return null;
  }
  return { steps, inputTokens, outputTokens };
}
