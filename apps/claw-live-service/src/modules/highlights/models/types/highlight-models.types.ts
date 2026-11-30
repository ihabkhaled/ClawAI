import type { HighlightPlatformModelRef, PaygSurface } from '@claw/shared-types';

import type { HighlightStage, Prisma } from '../../../../generated/prisma';
import type {
  HighlightModelImage,
  HighlightModelRequest,
} from '../../contracts/types/highlight-model.types';
import type { HighlightModelRate } from '../../contracts/types/highlight-pricing.types';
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

export type HighlightProviderCostInput = {
  idempotencyKey: string;
  jobId: string;
  stage: HighlightStage;
  provider: string;
  model: string;
  units: number;
  inputTokens: number | null;
  outputTokens: number | null;
  costMicroUsd: bigint | null;
  latencyMs: number;
  succeeded: boolean;
};

export type HighlightPlatformSpend = {
  knownMicroUsd: bigint;
  unknownCalls: number;
};

/** One platform-paid pick: how to call it, its price and today's ceiling. */
export type HighlightPlatformPickDial = {
  ref: HighlightPlatformModelRef;
  rate: HighlightModelRate;
  budgetMicroUsd: number;
};

/** All a platform call reads of a request. */
export type HighlightPlatformDialRequest = Pick<
  HighlightModelRequest<unknown>,
  'prompt' | 'images' | 'maxOutputTokens' | 'signal'
>;
