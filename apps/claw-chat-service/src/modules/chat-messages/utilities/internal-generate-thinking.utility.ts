import type { PaygSurface } from '@claw/shared-types';
import { geminiThinkingSetting, type GeminiThinkingSetting } from '@claw/shared-utilities';

import { INTERNAL_GENERATE_LOW_THINKING_SURFACES } from '../constants/internal-generate.constants';

/**
 * The thinking setting of one internal call, from the table chat and live-service share
 * (`geminiThinkingSetting`). Nothing for a call that asks to think or for another surface.
 */
export function internalGenerateThinking(call: {
  surface: PaygSurface;
  provider: string;
  model: string;
  thinking?: boolean;
}): GeminiThinkingSetting {
  const isCovered =
    call.thinking !== true && INTERNAL_GENERATE_LOW_THINKING_SURFACES.includes(call.surface);
  return isCovered ? geminiThinkingSetting(call.provider, call.model) : { extraOutputTokens: 0 };
}
