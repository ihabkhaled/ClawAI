import type { PlatformModelChain } from '../../model-choice/types/platform-model-choice.types';
import type { LivePolicy } from '../types/live-policy.types';

/** Live's three platform chains, each next to what the saved version holds. */
export function livePolicyChains(next: LivePolicy, saved: LivePolicy | null): PlatformModelChain[] {
  return [
    {
      path: 'summaryModelChain',
      needsVision: false,
      next: next.summaryModelChain,
      saved: saved?.summaryModelChain ?? [],
    },
    {
      path: 'visionModelChain',
      needsVision: true,
      next: next.visionModelChain,
      saved: saved?.visionModelChain ?? [],
    },
    {
      path: 'councilModelChain',
      needsVision: false,
      next: next.councilModelChain,
      saved: saved?.councilModelChain ?? [],
    },
  ];
}
