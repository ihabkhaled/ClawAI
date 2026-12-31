import { unreportedOutputTokens } from '@claw/shared-utilities';

import type { NormalizedStreamFragment } from '../types/provider-stream.types';

/**
 * The hidden tokens of one usage frame, by the rule the buffered reply uses (`total` minus prompt
 * and completion): 0 when they add up, so a later frame replaces an earlier one's gap. Undefined
 * when the frame does not state all three.
 */
export function streamHiddenTokens(
  fragment: Extract<NormalizedStreamFragment, { kind: 'usage' }>,
): number | undefined {
  const { totalTokens, promptTokens, completionTokens } = fragment;
  return totalTokens === undefined || promptTokens === undefined || completionTokens === undefined
    ? undefined
    : unreportedOutputTokens({
        usage: {
          total_tokens: totalTokens,
          prompt_tokens: promptTokens,
          completion_tokens: completionTokens,
        },
      });
}
