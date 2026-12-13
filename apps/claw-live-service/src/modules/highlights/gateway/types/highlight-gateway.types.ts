import type { HighlightStage } from '@claw/shared-types';
import type { z } from 'zod';

import type { HighlightPlatformChain } from '../../contracts/enums/highlight-platform-chain.enum';
import type { HighlightModelResult } from '../../contracts/types/highlight-model.types';
import type {
  highlightGatewayChargeAbortSchema,
  highlightGatewayChargeCommitSchema,
  highlightGatewayChargeOpenSchema,
  highlightGatewayEventDiscardSchema,
  highlightGatewayEventPublishSchema,
  highlightGatewayLeaseSchema,
  highlightGatewayPickedSchema,
  highlightGatewayPlatformSchema,
  highlightGatewayResearchSchema,
  highlightGatewaySourceLinkSchema,
  highlightGatewaySourceReadySchema,
  highlightGatewaySpeechSchema,
} from '../schemas/highlight-gateway-request.schema';
import type {
  highlightGatewayModelReplySchema,
  highlightGatewaySourceLinkReplySchema,
  highlightGatewaySourceReadyReplySchema,
} from '../schemas/highlight-gateway-reply.schema';

export type HighlightPlatformOperationSpec = {
  stage: HighlightStage;
  chain: HighlightPlatformChain;
  system: string;
  schema: z.ZodType<unknown>;
  maxOutputTokens: number;
  maxImages: number;
  /** The first part of a request id of this operation. */
  requestPrefix: string;
};

export type HighlightPickedOperationSpec = {
  system: string;
  maxPromptChars: number;
  maxOutputTokens: number;
  maxImages: number;
};

export type HighlightGatewayLease = z.infer<typeof highlightGatewayLeaseSchema>;
export type HighlightGatewayChargeOpen = z.infer<typeof highlightGatewayChargeOpenSchema>;
export type HighlightGatewayChargeCommit = z.infer<typeof highlightGatewayChargeCommitSchema>;
export type HighlightGatewayChargeAbort = z.infer<typeof highlightGatewayChargeAbortSchema>;
export type HighlightGatewayPlatformCall = z.infer<typeof highlightGatewayPlatformSchema>;
export type HighlightGatewayPickedCall = z.infer<typeof highlightGatewayPickedSchema>;
export type HighlightGatewayResearch = z.infer<typeof highlightGatewayResearchSchema>;
export type HighlightGatewaySpeech = z.infer<typeof highlightGatewaySpeechSchema>;
export type HighlightGatewaySourceReady = z.infer<typeof highlightGatewaySourceReadySchema>;
export type HighlightGatewaySourceLink = z.infer<typeof highlightGatewaySourceLinkSchema>;
export type HighlightGatewaySourceReadyReply = z.infer<
  typeof highlightGatewaySourceReadyReplySchema
>;
export type HighlightGatewaySourceLinkReply = z.infer<typeof highlightGatewaySourceLinkReplySchema>;
export type HighlightGatewayEventPublish = z.infer<typeof highlightGatewayEventPublishSchema>;
export type HighlightGatewayEventDiscard = z.infer<typeof highlightGatewayEventDiscardSchema>;

/** A model result as it travels: amounts are digit strings. */
export type HighlightGatewayModelReply = z.infer<typeof highlightGatewayModelReplySchema>;

export type HighlightWireableModelResult = HighlightModelResult<unknown>;

/** Whether a reply the worker waits for ever reaches it. */
export interface HighlightReplyDelivery {
  onUndelivered: (listener: () => void) => void;
}
