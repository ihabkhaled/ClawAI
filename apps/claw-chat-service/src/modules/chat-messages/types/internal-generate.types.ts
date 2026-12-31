import type { PaygFinalizeUsage, PaygHold } from '@claw/shared-entitlements';
import type { PaygFinalizeOutcome, PaygSurface } from '@claw/shared-types';

import type { InternalGenerateSettlement } from '../enums/internal-generate-settlement.enum';
import type { LlmResponse, ResolvedProviderConfig } from './execution.types';
import type { ChokepointUsage } from './payg.types';
import type { UnbilledThinkingSpend } from './unbilled-thinking.types';

export type InternalGenerateRequest = {
  /** Who the provider call is billed to. Required: an unattributable paid call is refused. */
  userId: string;
  /** Which product surface spent the credit, so "where did my $5 go" stays answerable. */
  surface: PaygSurface;
  provider: string;
  model: string;
  systemPrompt: string;
  userPrompt: string;
  maxTokens?: number;
  /** Narrows the surface to the specific action, e.g. the workspace AI action name. */
  workflow?: string;
  /** JPEG images the model looks at; only the surfaces that allow them (validated by the DTO). */
  images?: InternalGenerateImage[];
};

export type InternalGenerateImage = {
  base64: string;
};

/** Everything `generateOnce` and `generateOnceStream` accept (the validated DTO). */
export type InternalGenerateArgs = InternalGenerateRequest & {
  requestId?: string;
  threadJobBudgetId?: string;
  /** Whether a reasoning model may think first. Absent means it may not. */
  thinking?: boolean;
  /** ClawAI pays this call: see `INTERNAL_GENERATE_PLATFORM_PAID_SURFACES`. */
  platformPaid?: boolean;
  /** The caller settles the hold: see `INTERNAL_GENERATE_CALLER_SETTLED_SURFACES`. */
  settlement?: InternalGenerateSettlement;
};

/** Whose tokens one internal call counts against the quota, and whether any do. */
export type InternalGenerateUsageOwner = Pick<
  InternalGenerateArgs,
  'userId' | 'surface' | 'platformPaid'
>;

/** The hold `generate` left open, and the usage it is to be charged on. */
export type InternalGenerateSettlementTicket = {
  reservationId: string | null;
  usage: PaygFinalizeUsage;
  toolCalls: number;
};

/** The reply of `generate/settle`. `costMicroUsd` only for a pay-as-you-go user, as in generate. */
export type InternalGenerateSettleResponse = {
  settled: boolean;
  costMicroUsd?: number;
};

/** A provider reply as the internal endpoint reads it (proven hidden thinking is in `outputTokens`). */
export type InternalGenerateReply = LlmResponse;

export type InternalGenerateResponse = {
  content: string;
  provider: string;
  model: string;
  inputTokens?: number;
  outputTokens?: number;
  durationMs: number;
  /**
   * True when the output ceiling was cut down to fit the caller's remaining
   * pay-as-you-go credit.
   *
   * Returned so the calling service can tell its own user the answer was
   * shortened by their balance rather than by the model. A silently short
   * answer is the failure this field exists to prevent.
   */
  clamped: boolean;
  /**
   * What this call cost, in integer micro-USD, for a pay-as-you-go user only.
   *
   * Taken from the settled outcome through `paygDisclosableCost`: absent for a
   * subscriber, a trial, an administrator, an unmetered call or a settlement
   * that failed, and `0` is a real value. Never an estimate.
   */
  costMicroUsd?: number;
  /**
   * The credit holds that already wrote this call's usage row. A caller that writes its own ledger line for the
   * tokens names them there, or the call is counted twice. Absent when no hold wrote one.
   */
  settledReservationIds?: string[];
  /**
   * `true` only when the platform paid: no user quota and no wallet moved. `costMicroUsd` is then never
   * sent; the caller prices the measured token counts with its own rate to book the platform's spend.
   */
  platformPaid?: true;
  /** Present when the caller asked to settle: nothing is charged or counted yet. */
  settlement?: InternalGenerateSettlementTicket;
  /** Tokens the provider billed that are not in `outputTokens`: no user pays them, a paying caller books them. */
  unreportedOutputTokens?: number;
};

/** What the controller hands the stream runner besides the request. */
export type InternalGenerateStreamOptions = {
  /** Aborted when the caller goes away; stops the provider call and gives the hold back. */
  signal: AbortSignal;
  /** Called with the size of every chunk the provider actually sent. */
  onActivity: (chunkChars: number) => void;
};

/**
 * One line of the `generate-stream` response body.
 *
 * `activity` is written only when provider bytes arrived, never on a timer: a
 * timer ping would make a stuck model look alive. Exactly one terminal line
 * (`result` or `error`) ends the stream.
 */
export type InternalGenerateFrame =
  | { type: 'activity' }
  | { type: 'result'; data: InternalGenerateResponse }
  | { type: 'error'; status: number; code: string; message: string };

export type InternalGenerateErrorFrame = Extract<InternalGenerateFrame, { type: 'error' }>;

/** The provider hop of one internal generate call, after the hold exists. */
export type PreparedInternalGenerate = {
  hold: PaygHold;
  provider: string;
  model: string;
  url: string;
  allowedHosts: ReadonlySet<string>;
  apiKey: string;
  gatewayHeaders?: Record<string, string>;
  isOllamaConnector: boolean;
  /** False when the connector says the provider cannot stream. */
  streaming: boolean;
  promptTextForEstimate: string;
  systemPrompt: string;
  userPrompt: string;
  images: readonly InternalGenerateImage[];
  /** What the images count as prompt tokens, in the hold and in any estimated usage. */
  imagePromptTokens: number;
  /** The held output limit sent to the provider: the answer budget and any thinking room (ADR-357). */
  cappedMaxTokens: number;
  /** Sent to a Gemini model that would otherwise spend the output cap thinking. */
  reasoningEffort?: string;
  /** The model's lowest level, sent so a helper does not think at the provider's own default (ADR-358). */
  defaultEffort?: string;
};

/** How internal generate learns a model's lowest level, and records one the provider refused. */
export type InternalGenerateEffortDefaults = {
  resolve: (provider: string, model: string) => Promise<string | undefined>;
  refused: (provider: string, model: string, value: string) => void;
};

/** The slice of an HTTP response the NDJSON writer needs, so a test can hand it a plain object. */
export type NdjsonSink = {
  writableEnded: boolean;
  destroyed: boolean;
  statusCode: number;
  setHeader: (name: string, value: string) => unknown;
  flushHeaders: () => void;
  write: (chunk: string) => unknown;
  end: () => unknown;
};

/** A sink that also reports when the other side goes away. */
export type NdjsonResponse = NdjsonSink & {
  once: (event: 'close', listener: () => void) => unknown;
  off: (event: 'close', listener: () => void) => unknown;
};

/** The connector lookup the chat path and internal generate share. */
export type ProviderConfigResolver = (provider: string) => Promise<ResolvedProviderConfig>;

/**
 * The chokepoint's billing steps, as `ChatExecutionManager` implements them, so
 * internal generate settles and counts through the same code as chat.
 */
export type ChokepointLedger = {
  recordUnbilledThinking: (
    userId: string,
    response: UnbilledThinkingSpend,
    context: string,
  ) => void;
  finalizePaygHold: (
    hold: PaygHold,
    response: LlmResponse,
  ) => Promise<PaygFinalizeOutcome | undefined>;
  paygUsageOf: (response: LlmResponse) => PaygFinalizeUsage;
  disclosableCostOf: (
    hold: PaygHold,
    outcome: PaygFinalizeOutcome | undefined,
  ) => number | undefined;
  recordChokepointUsage: (
    userId: string,
    response: ChokepointUsage,
    settledReservationIds?: readonly string[],
  ) => Promise<void>;
};
