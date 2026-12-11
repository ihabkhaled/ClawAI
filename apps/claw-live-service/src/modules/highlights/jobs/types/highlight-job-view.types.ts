import type {
  HighlightConfigResponse,
  HighlightRefundView,
  HighlightYoutubeAvailability,
} from '@claw/shared-types';

/** What a job view needs beyond its own rows. */
export type HighlightJobViewFacts = {
  rightsAttested: boolean;
  walletChargeMicroUsd: number | null;
  youtubeUpload: HighlightYoutubeAvailability;
  /** Hours after the job finishes in which its results can be downloaded. */
  resultRetentionHours: number;
  /** Set when the job delivered nothing and is being, or was, refunded. */
  refund?: HighlightRefundView | null;
};

export type HighlightApprovalDefaults = Pick<
  HighlightConfigResponse,
  'defaultApprovedMaxMicroUsd' | 'maxApprovedMaxMicroUsd'
>;
