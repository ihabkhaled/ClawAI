import type { PluginToolRiskLevel } from '@claw/shared-types';

import type { ChatSurface } from '../../../common/enums/chat-surface.enum';
import type { ToolDefinitionDto } from '../dto/runtime-v2.dto';
import type { PluginInvokeStatus } from '../enums/plugin-invoke-status.enum';
import type { PluginNoticeCode } from '../enums/plugin-notice-code.enum';
import type { AssembledContext } from './context.types';
import type { ExecutionOptions } from './execution-options.types';
import type { LlmResponse } from './execution.types';
import type { PluginConsentCard } from './plugin-consent.types';
import type { NormalizedToolCall } from './provider-tool.types';

/** One `@mention` the user sent with a message (`pluginRefs`). */
export type PluginRef = {
  installId: string;
  /** Present when the user picked one tool rather than the whole plugin. */
  toolName?: string | undefined;
  label: string;
};

/** A tool plugin-service offers for this turn, already namespaced `plugin_<slug>_<tool>`. */
export type ResolvedPluginTool = {
  nativeName: string;
  installId: string;
  pluginSlug: string;
  toolName: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  riskLevel: PluginToolRiskLevel;
};

export type PluginLoopLimits = {
  maxRounds: number;
  maxCallsPerTurn: number;
  timeoutMs: number;
};

export type PluginNotice = { code: PluginNoticeCode; pluginSlug?: string | undefined };

export type PluginResolveRequest = {
  userId: string;
  surface: ChatSurface;
  refs: readonly PluginRef[];
};

export type PluginResolveResult = {
  tools: readonly ResolvedPluginTool[];
  /** Text for the system prompt (what each plugin is, how to use it). May be empty. */
  systemBlock: string;
  limits: PluginLoopLimits;
  notices: readonly PluginNotice[];
};

export type PluginInvokeRequest = {
  userId: string;
  installId: string;
  toolName: string;
  args: Record<string, unknown>;
  conversationId: string;
  messageId?: string | undefined;
  surface: ChatSurface;
  /** True once any untrusted tool result is already in the model context this turn. */
  tainted: boolean;
  /** Set when a call resumes after the user said yes: the same call id as the one that asked. */
  callId?: string | undefined;
  /** The consent request the user approved on the card. plugin-service spends it once. */
  consentRequestId?: string | undefined;
  /**
   * The user request this call belongs to, for plugin-service's run ledger: a change is made once per run id
   * whatever the lane, tier, fallback or redelivery that asks. Absent for a caller with no run (its own approval stands).
   */
  run?: PluginRunTag | undefined;
  /** True for a zero-retention turn: nothing of the call's result or arguments is kept past the call. */
  zeroRetention?: boolean | undefined;
};

/** One call's place in a run: the request, the loop that makes it, and its number among that loop's calls of the tool. */
export type PluginRunTag = { id: string; owner: string; ordinal: number };

export type PluginInvokeResult = {
  status: PluginInvokeStatus;
  content?: string | undefined;
  truncated: boolean;
  durationMs: number;
  errorCode?: string | undefined;
  /** The call id plugin-service used; needed to resume the same call after a yes. */
  callId?: string | undefined;
  /** The open consent question, when the status is CONSENT_REQUIRED and the service raised one. */
  consent?: PluginConsentCard | undefined;
};

/** What the UI shows for one call, stored on the assistant message as `pluginCalls`. */
export type PluginCallRecord = {
  callId: string;
  round: number;
  pluginSlug: string;
  toolName: string;
  title: string;
  riskLevel: PluginToolRiskLevel;
  status: PluginInvokeStatus;
  durationMs: number;
  truncated: boolean;
  errorCode?: string | undefined;
  /** Capped plain text of what the plugin returned. Never rendered as HTML. */
  resultExcerpt?: string | undefined;
};

/**
 * The run's taint flag (N1). One object per user request, built with the context and shared by every copy of it (the
 * gateway, a lab step, a lane, a continuation all spread the context, so they all hold this same object). It is only
 * ever raised: `tainted` goes false to true and never back. A tool ran, or web text was put in a prompt: every later
 * step of the run asks again for every change. `calls` is what ran, for the stored answer.
 */
export type PluginTaint = {
  tainted: boolean;
  calls: PluginCallRecord[];
  /** A platform tool loop ran in this run, so the stored answer says when no change did. */
  platformTurn?: boolean;
};

/** What a model round gets: the context to send and the options to send it with. */
export type PluginModelRound = {
  round: number;
  context: AssembledContext;
  options: ExecutionOptions;
};

/** What a model may be offered natively: nothing once its vendor refused, else what its catalog row proves. */
export type NativeToolFlags = {
  nativeToolsOff?: boolean;
  nativeToolsProven?: boolean;
};

export type PluginToolLoopArgs = {
  context: AssembledContext;
  executionOptions: ExecutionOptions | undefined;
  /** The answering model, so its catalog row can prove it takes function tools (rule 59). */
  provider?: string | undefined;
  model?: string | undefined;
  /** One paid model call. The caller owns billing: every round is its own chokepoint call. */
  callModel: (round: PluginModelRound) => Promise<LlmResponse>;
  messageId?: string | undefined;
  threadId?: string | undefined;
  /** The user request all lanes, tiers and retries of this answer share (see `PluginTurn.runId`). */
  runId?: string | undefined;
  zeroRetention?: boolean | undefined;
};

/** A Runtime risk class, as a tool definition carries it. */
export type PluginRiskClass = ToolDefinitionDto['riskClasses'][number];

export type PluginRiskClassMap = Readonly<Record<PluginToolRiskLevel, PluginRiskClass>>;

/** Plugin tools that passed the Runtime definition schema, with their definitions. */
export type PluginToolCatalog = {
  accepted: ResolvedPluginTool[];
  definitions: ToolDefinitionDto[];
};

/** What the loop carries from one model round to the next. */
export type PluginLoopRoundState = {
  context: AssembledContext;
  records: PluginCallRecord[];
  notices: PluginNotice[];
  /** What the model said between tool calls (ADR-289). */
  segments: string[];
  callsMade: number;
  /** Model calls made so far: the next one's round number, each with its own hold. */
  paidCalls: number;
  /** The vendor refused our function tools: the rest of this loop sends none. */
  toolsRefused: boolean;
  /** Calls with a wrong tool name, target or operation handed back to the model so far. */
  corrections: number;
  tainted: boolean;
  /** Names this loop in the run ledger: the first loop to claim a change owns it, every other loop only replays. */
  runOwner: string;
  /** How many calls of each tool this loop has made so far (key: install id and tool name). */
  ordinals: Map<string, number>;
};

export type PluginExecuteCallsInput = {
  args: PluginToolLoopArgs;
  state: PluginLoopRoundState;
  round: number;
  calls: readonly NormalizedToolCall[];
  byName: ReadonlyMap<string, ResolvedPluginTool>;
  maxCallsPerTurn: number;
};
