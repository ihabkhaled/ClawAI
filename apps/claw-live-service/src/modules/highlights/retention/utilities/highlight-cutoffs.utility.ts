import type { HighlightPolicyConfig } from '@claw/shared-types';

import type { HighlightRetentionCutoffs } from '../types/highlight-retention.types';

export function highlightRetentionCutoffs(
  now: Date,
  config: HighlightPolicyConfig | null,
): HighlightRetentionCutoffs {
  if (config === null) {
    return { now, sourceEndedBefore: null, clipsEndedBefore: null, jobsEndedBefore: null };
  }
  const ago = (hours: number): Date => new Date(now.getTime() - hours * 3_600_000);
  return {
    now,
    sourceEndedBefore: ago(config.sourceRetentionHours),
    clipsEndedBefore: ago(config.clipRetentionDays * 24),
    jobsEndedBefore: ago(config.jobRetentionDays * 24),
  };
}
