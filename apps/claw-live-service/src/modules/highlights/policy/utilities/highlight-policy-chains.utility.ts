import type { HighlightPolicyConfig } from '@claw/shared-types';

import type { PlatformModelChain } from '../../../model-choice/types/platform-model-choice.types';

/**
 * The policy's platform chains, each next to what the saved version holds. The two speech chains are
 * optional: an absent one is an empty list, so it asks the catalog about nothing.
 */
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
    {
      path: 'platformModelChains.speech',
      needsVision: false,
      needsAudio: true,
      next: next.platformModelChains.speech ?? [],
      saved: saved?.platformModelChains.speech ?? [],
    },
    {
      path: 'platformModelChains.speechClip',
      needsVision: false,
      needsAudio: true,
      next: next.platformModelChains.speechClip ?? [],
      saved: saved?.platformModelChains.speechClip ?? [],
    },
  ];
}
