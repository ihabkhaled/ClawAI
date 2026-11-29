import type { HighlightPublishSettings } from '@claw/shared-types';

import type { HighlightCallerPlan, HighlightQuote } from './highlight-job-requests.types';

export type HighlightNewJobSource = {
  quote: HighlightQuote;
  caller: HighlightCallerPlan;
  requestHash: string;
  publish: HighlightPublishSettings;
  /** Checked: the caller's own account, or null. */
  youtubeAccountId: string | null;
  approvedMaxMicroUsd: number;
};
