import { unreportedOutputTokens } from '@claw/shared-utilities';

import type { NormalizedStreamFragment } from '../types/provider-stream.types';

/**
 * The hidden tokens of one usage frame, by the rule the buffered reply uses (`total` minus prompt
 * and completion). Undefined when the frame does not state all three, or they add up.
 */
export function streamHiddenTokens(
  fragment: Extract<NormalizedStreamFragment, { kind: 'usage' }>,
): number | undefined {
  const hidden = unreportedOutputTokens({
    usage: {
      total_tokens: fragment.totalTokens,
      prompt_tokens: fragment.promptTokens,
      completion_tokens: fragment.completionTokens,
    },
  });
  return hidden > 0 ? hidden : undefined;
}
