import type { HighlightPolicyConfig } from '@claw/shared-types';

import type { PlatformModelChain } from '../../../model-choice/types/platform-model-choice.types';

/** The policy's two platform chains, each next to what the saved version holds. */
export function highlightPolicyChains(
  next: HighlightPolicyConfig,
  saved: HighlightPolicyConfig | null,
): PlatformModelChain[] {
  return [
    {
      path: 'platformModelChains.vision',
      needsVision: true,
      next: next.platformModelChains.vision,
      saved: saved?.platformModelChains.vision ?? [],
    },
    {
      path: 'platformModelChains.text',
      needsVision: false,
      next: next.platformModelChains.text,
      saved: saved?.platformModelChains.text ?? [],
    },
  ];
}
