import type { HighlightConfigResponse, HighlightYoutubeAvailability } from '@claw/shared-types';

/** What a job view needs beyond its own rows. */
export type HighlightJobViewFacts = {
  rightsAttested: boolean;
  walletChargeMicroUsd: number | null;
  youtubeUpload: HighlightYoutubeAvailability;
};

export type HighlightApprovalDefaults = Pick<
  HighlightConfigResponse,
  'defaultApprovedMaxMicroUsd' | 'maxApprovedMaxMicroUsd'
>;
