import type { HighlightPolicySettings } from '@claw/shared-types';

export type ActiveHighlightPolicy = {
  version: number;
  config: HighlightPolicySettings;
};
