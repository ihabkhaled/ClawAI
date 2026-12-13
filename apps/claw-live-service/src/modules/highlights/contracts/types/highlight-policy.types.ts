import type { HighlightPolicySettings } from '@claw/shared-types';

export type ActiveHighlightPolicy = {
  version: number;
  config: HighlightPolicySettings;
};

/** The two settings that size the shortlist. A policy version that never named one uses its default. */
export type HighlightShortlistSettings = Pick<
  HighlightPolicySettings,
  'candidatesPerClip' | 'maxCandidates'
>;
