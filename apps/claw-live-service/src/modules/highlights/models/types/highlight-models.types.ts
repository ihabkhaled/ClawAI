import type { PaygSurface } from '@claw/shared-types';

import type { HighlightStage, Prisma } from '../../../../generated/prisma';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type {
  HighlightModelImage,
  HighlightModelRequest,
} from '../../contracts/types/highlight-model.types';
import type { HighlightBudgetBucket } from '../enums/highlight-budget-bucket.enum';
import type { HighlightChatOutcomeKind } from '../enums/highlight-chat-outcome-kind.enum';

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
};

export type HighlightProviderAnswer = {
  content: string;
  inputTokens: number | null;
  outputTokens: number | null;
};

export type HighlightChatAnswer = HighlightProviderAnswer & {
  /** Present only for a pay-as-you-go user; absent means not disclosed. */
  costMicroUsd: bigint | null;
  /** The answer was cut to fit the user's balance. */
  clamped: boolean;
  /** chat confirms the user paid nothing for this call. */
  platformPaid: boolean;
};

export type HighlightCallFailureOutcome =
  | { kind: HighlightChatOutcomeKind.NOT_SENT }
  | { kind: HighlightChatOutcomeKind.REJECTED; status: number; code: string | null }
  | { kind: HighlightChatOutcomeKind.UNKNOWN };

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
  reply: Prisma.InputJsonValue;
  inputTokens: number | null;
  outputTokens: number | null;
  chargedMicroUsd: bigint;
  costDisclosed: boolean;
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
};

export type HighlightBudgetClient = Pick<PrismaService, 'highlightProviderCost'>;

export type HighlightPlatformSpend = {
  knownMicroUsd: bigint;
  unknownCalls: number;
};

/** One dial of a platform-paid pick: chat's request id and the user prompt it sends. */
export type HighlightPlatformPickDial = {
  dialId: string;
  userPrompt: string;
};

/** All a platform call reads of a request. */
export type HighlightPlatformDialRequest = Pick<
  HighlightModelRequest<unknown>,
  'prompt' | 'images' | 'maxOutputTokens' | 'signal'
>;
