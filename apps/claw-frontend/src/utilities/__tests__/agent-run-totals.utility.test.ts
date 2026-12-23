import { describe, expect, it } from 'vitest';

import { readAgentRunTotals } from '@/utilities/agent-run-totals.utility';

const stored = (runTotals: unknown): Record<string, unknown> => ({
  runtimeV2: { runId: 'run-1', generation: 'gen-1', runTotals },
});

describe('readAgentRunTotals', () => {
  it('reads the totals of a run of several steps', () => {
    expect(
      readAgentRunTotals(stored({ steps: 6, inputTokens: 700_000, outputTokens: 2_400 })),
    ).toEqual({ steps: 6, inputTokens: 700_000, outputTokens: 2_400 });
  });

  it('is null for an old message with no totals', () => {
    expect(readAgentRunTotals({ runtimeV2: { runId: 'run-1', generation: 'gen-1' } })).toBeNull();
    expect(readAgentRunTotals({})).toBeNull();
    expect(readAgentRunTotals(null)).toBeNull();
  });

  it('is null for a run of one step: the last step already is the whole run', () => {
    expect(readAgentRunTotals(stored({ steps: 1, inputTokens: 5, outputTokens: 1 }))).toBeNull();
  });

  it.each([
    ['a string count', { steps: 2, inputTokens: '5', outputTokens: 1 }],
    ['a negative count', { steps: 2, inputTokens: -5, outputTokens: 1 }],
    ['a fractional count', { steps: 2.5, inputTokens: 5, outputTokens: 1 }],
    ['a missing count', { steps: 2, inputTokens: 5 }],
    ['not an object', 'lots'],
  ])('is null for %s, never a guess', (_label, value) => {
    expect(readAgentRunTotals(stored(value))).toBeNull();
  });
});
