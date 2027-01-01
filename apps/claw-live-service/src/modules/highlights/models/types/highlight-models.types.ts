import type { PaygSurface } from '@claw/shared-types';
import type { z } from 'zod';

import type { HighlightStage } from '../../../../generated/prisma';
import type { PrismaSession } from '../../../../generated/prisma/client';
import type { InputJsonValue } from '../../contracts/types/highlight-json.types';
import type { HighlightSpendTicket } from '../../contracts/types/highlight-charge.types';
import type {
  HighlightModelImage,
  HighlightModelRequest,
} from '../../contracts/types/highlight-model.types';
import type { HighlightModelRate } from '../../contracts/types/highlight-pricing.types';
import type { HighlightBudgetBucket } from '../enums/highlight-budget-bucket.enum';
import type { HighlightChatOutcomeKind } from '../enums/highlight-chat-outcome-kind.enum';
import type {
  highlightChatSettlementSchema,
  highlightPendingSettlementSchema,
} from '../schemas/highlight-model-service.schema';

/** The body chat-service's internal generate takes for a pick. */
export type HighlightChatGenerateBody = {
  userId: string;
  requestId: string;
  surface: PaygSurface;
  provider: string;
  model: string;
  systemPrompt: string;
  userPrompt: string;
  maxTokens: number;
  thinking: boolean;
  workflow: string;
  images?: HighlightModelImage[];
  /** ClawAI pays (a Free job): chat takes no wallet hold and counts no token quota. */
  platformPaid?: true;
  /** Chat holds the user's credit and charges nothing until live says the reply is usable. */
  settlement?: 'CALLER';
};

export type HighlightProviderAnswer = {
  content: string;
  inputTokens: number | null;
  outputTokens: number | null;
  /** Output tokens the provider billed and did not report as output; chat already adds proven thinking to it. */
  unreportedOutputTokens?: number;
};

export type HighlightChatSettlement = z.infer<typeof highlightChatSettlementSchema>;

export type HighlightPendingSettlement = z.infer<typeof highlightPendingSettlementSchema>;

/** A hold chat left open: the id it was generated under and the ticket to settle it with. */
export type HighlightHeldReply = Pick<HighlightPendingSettlement, 'chatRequestId' | 'settlement'>;

/** Which request a pick call is, whoever its reply schema is for. */
export type HighlightPickIdentity = {
  requestId: string;
  jobId: string;
  userId: string;
  provider: string;
  model: string;
};

/** What chat said it did with a hold. */
export type HighlightSettleAnswer = {
  /** False when the hold was already settled, or auth had taken it back. */
  settled: boolean;
  costMicroUsd: bigint | null;
};

/** What settling one recorded reply came to. `counted` is what the job's total holds. */
export type HighlightSettledCharge = {
  counted: bigint;
  costMicroUsd: bigint | null;
};

export type HighlightChatAnswer = HighlightProviderAnswer & {
  /** Present only for a pay-as-you-go user; absent means not disclosed. */
  costMicroUsd: bigint | null;
  /** The answer was cut to fit the user's balance. */
  clamped: boolean;
  /** chat confirms the user paid nothing for this call. */
  platformPaid: boolean;
  /** Present when chat left the hold open for live to settle: nothing is charged yet. */
  settlement: HighlightChatSettlement | null;
};

export type HighlightCallFailureOutcome =
  | { kind: HighlightChatOutcomeKind.NOT_SENT }
  | { kind: HighlightChatOutcomeKind.REJECTED; status: number; code: string | null }
  /** `code` is chat's own code when it answered with one (it says whose fault the failure is). */
  | { kind: HighlightChatOutcomeKind.UNKNOWN; code?: string };

export type HighlightChatOutcome =
  { kind: HighlightChatOutcomeKind.OK; answer: HighlightChatAnswer } | HighlightCallFailureOutcome;

export type HighlightPlatformOutcome =
  | { kind: HighlightChatOutcomeKind.OK; answer: HighlightProviderAnswer }
  | HighlightCallFailureOutcome;

export type HighlightConnectorConfig = {
  apiKey: string;
  baseUrl: string;
};

export type HighlightParsedReply<TReply> = { ok: true; value: TReply } | { ok: false };

export type HighlightRecordedCallInput = {
  requestId: string;
  jobId: string;
  stage: HighlightStage;
  provider: string;
  model: string;
  reply: InputJsonValue;
  inputTokens: number | null;
  outputTokens: number | null;
  chargedMicroUsd: bigint;
  costDisclosed: boolean;
  pendingSettlement?: HighlightPendingSettlement;
};

/** A recorded call before what it counts is known. */
export type HighlightRecordedCallDraft = Omit<
  HighlightRecordedCallInput,
  'chargedMicroUsd' | 'costDisclosed'
>;

/** What a billed pick dial the user did not pay for cost the platform. */
export type HighlightAbsorbedCost = {
  userId: string;
  /** Null when it cannot be known: counted at the fixed figure, never zero. */
  costMicroUsd: bigint | null;
  /** The reply could not be used (unreadable, empty, blocked, cut off). */
  unusableReply: boolean;
  /**
   * ADR-305: the reply was cut off by our own output limit. The platform pays and the row is kept, but it is
   * booked to no user (not the daily unpaid limit) and is no unusable strike of the model.
   */
  systemFault?: boolean;
  inputTokens: number | null;
  outputTokens: number | null;
  latencyMs: number;
};

export type HighlightUnusableCounts = { unusable: number; usable: number };

/** What settling a recorded reply needs to know of it. */
export type HighlightRecordedReply = HighlightPickIdentity & {
  /** What the record counts while the charge is pending: the reserved maximum. */
  chargedMicroUsd: bigint;
};

/** One billed dial of a pick: its live reservation, its platform cost row and chat's id. */
export type HighlightBilledDial = {
  /** The repair attempt, the last one: a cut-off reply of it is named, not retried again (ADR-305). */
  finalTry: boolean;
  ticket: HighlightSpendTicket;
  dialKey: string;
  chatRequestId: string;
  rate: HighlightModelRate;
  startedAt: number;
};

/** The cost row a reservation writes before its call. */
export type HighlightBudgetRow = {
  idempotencyKey: string;
  jobId: string;
  stage: HighlightStage;
  provider: string;
  model: string;
  units: number;
};

export type HighlightBudgetDialLimit = { keyPrefix: string; max: number };

export type HighlightBudgetReservation = {
  bucket: HighlightBudgetBucket;
  /** What the call counts while it runs. */
  reservedMicroUsd: bigint;
  row: HighlightBudgetRow;
  /** At most `max` dials of the keys that start with `keyPrefix`. */
  dialLimit?: HighlightBudgetDialLimit;
};

/** One reservation with today's cap, as the ledger takes it. */
export type HighlightBudgetClaim = HighlightBudgetReservation & {
  freeJob: boolean;
  capMicroUsd: bigint;
  since: Date;
};

/** What replaces a reservation once its call ended. */
export type HighlightBudgetSettlement = {
  costMicroUsd: bigint | null;
  inputTokens: number | null;
  outputTokens: number | null;
  latencyMs: number;
  succeeded: boolean;
  absorbedUserId?: string;
  unusableReply?: boolean;
};

export type HighlightBudgetClient = PrismaSession;

export type HighlightPlatformSpend = {
  knownMicroUsd: bigint;
  unknownCalls: number;
};

/** One dial of a platform-paid pick: chat's request id and the user prompt it sends. */
export type HighlightPlatformPickDial = {
  dialId: string;
  userPrompt: string;
  /** The repair attempt, the last one (ADR-305). */
  finalTry: boolean;
};

/** All a platform call reads of a request. */
export type HighlightPlatformDialRequest = Pick<
  HighlightModelRequest<unknown>,
  'prompt' | 'images' | 'maxOutputTokens' | 'signal'
>;
