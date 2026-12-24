import { type FinalizeInput, type SettledPromptSlices } from '../types/quota.types';

/**
 * Splits the prompt of one settled call into disjoint slices (fresh, cache read, cache write), as the
 * credit-hold rows do, so a row attributes every prompt token once. Clamped to the prompt, so a
 * malformed report can never make a slice negative or the sum exceed `inputTokens`.
 */
export function splitSettledPrompt(
  input: Pick<FinalizeInput, 'inputTokens' | 'cachedTokens' | 'cacheWriteTokens'>,
): SettledPromptSlices {
  const cachedTokens = Math.min(Math.max(0, input.cachedTokens ?? 0), input.inputTokens);
  const cacheWriteTokens = Math.min(
    Math.max(0, input.cacheWriteTokens ?? 0),
    input.inputTokens - cachedTokens,
  );
  return {
    freshTokens: input.inputTokens - cachedTokens - cacheWriteTokens,
    cachedTokens,
    cacheWriteTokens,
  };
}
