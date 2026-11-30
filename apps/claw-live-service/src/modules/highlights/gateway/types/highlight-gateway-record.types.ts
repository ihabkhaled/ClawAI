import type { HighlightErrorCode, HighlightPauseReason } from '@claw/shared-types';

import type {
  HighlightJob,
  HighlightJobModel,
  HighlightRendition,
} from '../../../../generated/prisma';
import type { HighlightChargeOutcomeKind } from '../../contracts/enums/highlight-charge-outcome-kind.enum';
import type { HighlightFixedCharge } from '../../contracts/types/highlight-charge.types';
import type { HighlightGatewayRefusal } from '../enums/highlight-gateway-refusal.enum';

export type HighlightGatewayJob = HighlightJob & { models: HighlightJobModel[] };

export type HighlightGatewayRendition = HighlightRendition & { clip: { jobId: string } };

/** What the API works out for a charge key, beside the job's own facts. */
export type HighlightGatewayPricedUnit = Pick<
  HighlightFixedCharge,
  'kind' | 'units' | 'amountMicroUsd'
>;

export type HighlightGatewayCommitReply =
  | { kind: HighlightChargeOutcomeKind.COMPLETED; chargedMicroUsd: string }
  | { kind: HighlightChargeOutcomeKind.PAUSED; reason: HighlightPauseReason };

export type HighlightGatewayErrorAnswer = {
  status: number;
  body: { gatewayCode?: HighlightGatewayRefusal; errorCode?: HighlightErrorCode };
};
