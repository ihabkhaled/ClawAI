import type { PaygHold } from '@claw/shared-entitlements';
import type { TokenLedgerContext } from '@claw/shared-types';

import type { AssembledContext } from './context.types';
import type { ExecutionOptions } from './execution-options.types';
import type { LlmResponse, OllamaChatResponse } from './execution.types';
import type { LabCallAdmission } from './lab-run.types';
import type { OllamaCloudToolCall } from './ollama-cloud-tool.types';
import type { ChokepointCall, PaygCallOptions } from './payg.types';
import type { StreamContext } from './stream-execution.types';

/** One piece of Ollama work the web Stop can end. */
export type OllamaStop = {
  /** Aborts the model request when the user presses Stop. */
  signal: AbortSignal;
  /** True once Stop ended this work. A caller's deadline is not on this signal. */
  stopped: () => boolean;
  /** True when this scope registered the key itself, and so took any Stop carried over from research. */
  owned: boolean;
  /** Stops listening, and gives the key back when this scope registered it. */
  close: () => void;
};

/** A signal that follows another one only when the user stopped it. */
export type FollowedStop = {
  signal: AbortSignal;
  detach: () => void;
};

/** One whole Ollama answer that is fetched under Stop and then replayed as a stream. */
export type SimulatedOllamaTarget = {
  provider: string;
  model: string;
  context: AssembledContext;
  startTime: number;
  usedFallback: boolean;
  maxOutputTokens: number | undefined;
  streamContext: StreamContext;
};

/** One turn of the Ollama Cloud tool loop, as the loop reads it. */
export type ToolLoopTurnResult = {
  data: OllamaChatResponse;
  toolCalls: OllamaCloudToolCall[];
  content: string;
};

/** What the cancelled answer of a stopped call is built from. */
export type CancelledCallSource = {
  provider: string;
  model: string;
  context: AssembledContext;
  startTime: number;
  usedFallback: boolean;
};

/** One paid buffered pass, as the chokepoint takes its hold and sends it. */
export type HeldDispatchRequest = {
  call: ChokepointCall;
  executionOptions: ExecutionOptions | undefined;
  ledgerContext: TokenLedgerContext;
  paygCall: PaygCallOptions | undefined;
  lab: LabCallAdmission | undefined;
  requestedMax: number;
};

/** The hold of a pass and the answer it is settled on. */
export type HeldDispatchResult = {
  hold: PaygHold;
  response: LlmResponse;
};
