import { randomUUID } from 'node:crypto';

import { Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { BusinessException, ProviderFunctionToolsRejectedException } from '../../../common/errors';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import { ChatSurface } from '../../../common/enums/chat-surface.enum';
import { ToolChoiceMode } from '../../../common/enums/tool-choice-mode.enum';
import { PluginConsentPort } from '../clients/plugin-consent.port';
import { PluginInvokePort } from '../clients/plugin-invoke.port';
import {
  PLATFORM_REPORT_INSTRUCTION,
  PLUGIN_ANSWER_NOW_INSTRUCTION,
  PLUGIN_CALL_REFUSED_TEXT,
  PLUGIN_CONSENT_DECLINED_TEXT,
  PLUGIN_CONSENT_DENIED_CODE,
  PLUGIN_CONSENT_DENIED_TEXT,
  PLUGIN_CONSENT_EXPIRED_CODE,
  PLUGIN_CONSENT_EXPIRED_TEXT,
  PLUGIN_CONSENT_GRACE_MS,
  PLUGIN_CONSENT_MAX_WAITS,
  PLUGIN_CONSENT_UNAVAILABLE_CODE,
  PLUGIN_CONSENT_USED_CODE,
  PLUGIN_CONSENT_WAIT_SLICE_MS,
  PLUGIN_FAILED_WAIT,
  PLUGIN_LOOP_PLAIN_OPTIONS,
  PLUGIN_READ_FAILED_TEXT,
  PLUGIN_RUN_CODE_TEXT,
  PLUGIN_RUN_ID_MAX,
  PLUGIN_RUN_OUTCOME_UNKNOWN_CODE,
  PLUGIN_RUN_OUTCOME_UNKNOWN_TEXT,
  PLUGIN_STOPPED_WAIT,
  PLUGIN_UNKNOWN_EFFECT_CODES,
  PLUGIN_UNTRUSTED_RESULTS_INSTRUCTION,
} from '../constants/plugin-tools.constants';
import { MS_PER_SECOND } from '../constants/platform-need.constants';
import { NATIVE_TOOL_CALL_REJECTION_CODES } from '../constants/runtime-v2-native-tools.constants';
import type { ToolDefinitionDto } from '../dto/runtime-v2.dto';
import { ModelTurnKind } from '../enums/model-turn-kind.enum';
import { PluginConsentState } from '../enums/plugin-consent-state.enum';
import { PluginInvokeStatus } from '../enums/plugin-invoke-status.enum';
import { PluginNoticeCode } from '../enums/plugin-notice-code.enum';
import type { AssembledContext } from '../types/context.types';
import type { ConsentResume, PluginConsentCard } from '../types/plugin-consent.types';
import type { ExecutionOptions } from '../types/execution-options.types';
import type { LlmResponse } from '../types/execution.types';
import type {
  NativeToolFlags,
  PluginCallRecord,
  PluginExecuteCallsInput,
  PluginInvokeResult,
  PluginLoopLimits,
  PluginLoopRoundState,
  PluginNotice,
  PluginRef,
  PluginResolveResult,
  PluginRunTag,
  PluginToolCatalog,
  PluginToolLoopArgs,
  ResolvedPluginTool,
} from '../types/plugin-tools.types';
import type { NormalizedToolCall } from '../types/provider-tool.types';
import type { ToolTurn } from '../types/tool-turn.types';
import { ChatStreamService } from '../services/chat-stream.service';
import { RuntimeV2ToolLaneService } from '../services/runtime-v2-tool-lane.service';
import { platformChangeMayHaveRun, platformReadFailed } from '../utilities/platform-change.utility';
import { answerSegmentsField, keepAnswerSegment } from '../utilities/answer-segment.utility';
import { classifyModelTurn } from '../utilities/model-turn.utility';
import { capPlatformTools } from '../utilities/platform-need.utility';
import { toToolTurnCall } from '../utilities/provider-tool-translation.utility';
import { withoutPluginRefs } from '../utilities/plugin-refs.utility';
import { fencePluginResult, pluginResultExcerpt } from '../utilities/plugin-result-fence.utility';
import { toolsAllowedByRefs, toToolCatalog } from '../utilities/plugin-tool-definition.utility';
import { PlatformPauseLimiter } from './platform-pause-limiter.manager';
import { markTainted, recordPluginCalls, startsTainted } from '../utilities/plugin-taint.utility';
import { abortable } from '../utilities/abortable.utility';
import { noPauseSlot } from '../utilities/no-pause-slot.utility';
import { withCallerAbort } from '../../../common/utilities/abort-signal.utility';
import { isUserStopSignal } from '../utilities/user-stop.utility';

const REJECTED_CALL_CODES: ReadonlySet<string> = new Set(NATIVE_TOOL_CALL_REJECTION_CODES);

/**
 * Runs a message that @mentioned plugins: offers ONLY the mentioned plugins' tools to
 * the model as native tools, executes the calls through plugin-service, feeds each
 * result back as untrusted data and repeats, up to `loop.maxRounds` tool rounds and
 * `loop.maxCallsPerTurn` calls, then asks for the final answer with tools switched off.
 *
 * It does not call a model itself. `callModel` is one paid chokepoint call (so every
 * round is metered, held and ledgered by `callProvider` exactly like any other), and
 * the tool calls cost nothing here: plugin-service counts them as `PLUGIN_CALLS`. A
 * plugin-service outage never fails the message; it answers without the tools and says
 * so in `pluginNotices`.
 *
 * A gateway model (OpenRouter and the preset vendors) gets the tools natively when its catalog row proves it takes
 * them, like an agent run. An answer of a turn in which no change ran says so (`platformNoChange`).
 */
@Injectable()
export class PluginToolLoopManager {
  private readonly logger = new Logger(PluginToolLoopManager.name);

  constructor(
    private readonly plugins: PluginInvokePort,
    @Optional() private readonly consent?: PluginConsentPort,
    @Optional() private readonly stream?: ChatStreamService,
    @Optional() private readonly settings?: CachedSettingsReader,
    @Optional() private readonly pauses?: PlatformPauseLimiter,
    @Optional() private readonly toolLane?: RuntimeV2ToolLaneService,
  ) {}

  async run(args: PluginToolLoopArgs): Promise<LlmResponse> {
    const refs = args.context.pluginRefs ?? [];
    const base = withoutPluginRefs(args.context);
    // Every round of a tool loop is paid; the provider's own search is never added to one.
    const options = {
      ...(args.executionOptions ?? PLUGIN_LOOP_PLAIN_OPTIONS),
      vendorToolsOffer: false,
      ...(await this.nativeFlags(args)),
    };
    // What happened to a platform the turn needed but the user had not connected (declined, timed out, connected).
    const platformNotices = args.context.platformNotices ?? [];

    // No tools to offer: a platform the user did not connect. The model answers plainly, with the notice.
    if (refs.length === 0) return this.plainAnswer(args, base, options, platformNotices);
    const resolved = await this.resolve(args, refs);
    if (resolved === null) {
      return this.plainAnswer(args, base, options, [
        ...platformNotices,
        { code: PluginNoticeCode.SERVICE_UNAVAILABLE },
      ]);
    }
    const allowed = toolsAllowedByRefs(resolved.tools, refs);
    // Platforms chosen from the message (no @): a capped list, READ first, so a big server does not flood the prompt.
    const offered =
      args.context.platformAuto === true
        ? capPlatformTools(
            allowed,
            readChatSetting(this.settings, chatSettingsRegistry.settings.platformToolsPerTurn),
          )
        : allowed;
    const catalog = toToolCatalog(offered);
    if (catalog.accepted.length === 0) {
      return this.plainAnswer(args, base, options, [
        ...platformNotices,
        ...resolved.notices,
        ...(resolved.notices.length === 0 ? [{ code: PluginNoticeCode.NO_TOOLS }] : []),
      ]);
    }
    const state: PluginLoopRoundState = {
      context: this.withToolInstructions(base, resolved.systemBlock),
      records: [],
      notices: [...platformNotices, ...resolved.notices],
      segments: [],
      callsMade: 0,
      // Outside text already in the turn (evidence, files, links, earlier answers that used tools) counts as a
      // tool result already read: every change asks again.
      tainted: startsTainted(base),
      paidCalls: 0,
      // A refusal remembered from an earlier turn: no tools are sent, and the answer says so.
      toolsRefused: options.nativeToolsOff === true,
      corrections: 0,
      runOwner: randomUUID(),
      ordinals: new Map(),
    };
    if (state.toolsRefused) this.noteOnce(state, PluginNoticeCode.NO_TOOLS);
    return this.toolRounds(args, state, options, catalog, resolved.limits);
  }

  private async resolve(
    args: PluginToolLoopArgs,
    refs: readonly PluginRef[],
  ): Promise<PluginResolveResult | null> {
    try {
      return await this.plugins.resolve({
        userId: args.context.userId,
        surface: args.context.platformSurface ?? ChatSurface.CHAT,
        refs,
      });
    } catch (error: unknown) {
      this.logger.warn(
        `resolve: plugin-service unavailable, answering without tools — ${error instanceof Error ? error.message : 'unknown error'}`,
      );
      return null;
    }
  }

  private async toolRounds(
    args: PluginToolLoopArgs,
    state: PluginLoopRoundState,
    options: ExecutionOptions,
    catalog: PluginToolCatalog,
    limits: PluginLoopLimits,
  ): Promise<LlmResponse> {
    const { definitions } = catalog;
    const byName = new Map(catalog.accepted.map((tool) => [tool.nativeName, tool]));
    const { maxRounds, maxCallsPerTurn } = limits;

    for (let round = 1; round <= maxRounds; round += 1) {
      const response = await this.askModel(
        args,
        state,
        this.withCatalog(options, definitions, ToolChoiceMode.AUTO),
      );
      const outcome = classifyModelTurn(response);
      if (outcome.kind !== ModelTurnKind.TOOL_REQUEST) {
        return this.finish(
          await this.answerIfSilent(args, state, options, catalog, response),
          state,
        );
      }
      keepAnswerSegment({
        segments: state.segments,
        content: response.content,
        context: args.context,
        threadId: args.threadId,
        stream: this.stream,
      });
      const calls = outcome.toolCalls;
      const turn = await this.executeCalls({ args, state, round, calls, byName, maxCallsPerTurn });
      state.context = {
        ...state.context,
        toolTurns: [
          ...(state.context.toolTurns ?? []),
          { ...turn, assistantText: response.content },
        ],
      };
    }

    // Still asking for tools after the cap: stop offering them and ask for the answer.
    this.noteOnce(state, PluginNoticeCode.LIMIT_REACHED);
    const finalResponse = await this.askModel(
      args,
      state,
      this.withCatalog(options, definitions, ToolChoiceMode.NONE),
    );
    return this.finish(
      await this.answerIfSilent(args, state, options, catalog, finalResponse),
      state,
    );
  }

  /** The catalog-row proof or the remembered refusal for this model, as an agent run reads them. */
  private async nativeFlags(args: PluginToolLoopArgs): Promise<NativeToolFlags | undefined> {
    const { provider, model } = args;
    return provider === undefined || model === undefined
      ? undefined
      : this.toolLane?.nativeFlags(provider, model);
  }

  /**
   * One paid model call, each on its own round number (so its own hold). A vendor that refuses our function tools
   * is remembered and asked once more without them, the same way the agent lane records it. `correction` is said to
   * this call only: kept for later rounds it would ask for a change that has been made by then.
   */
  private async askModel(
    args: PluginToolLoopArgs,
    state: PluginLoopRoundState,
    options: ExecutionOptions,
    correction?: string,
  ): Promise<LlmResponse> {
    const ask = (sent: ExecutionOptions): Promise<LlmResponse> => {
      const round = state.paidCalls;
      state.paidCalls += 1;
      return args.callModel({
        round,
        context:
          correction === undefined
            ? state.context
            : this.withInstruction(state.context, correction),
        options: state.toolsRefused ? { ...sent, nativeToolsOff: true } : sent,
      });
    };
    try {
      return await ask(options);
    } catch (error: unknown) {
      if (this.isBadCall(error) && state.corrections <= this.correctionsAllowed()) {
        const next = this.correctCall(args, state, options, error);
        return this.askModel(args, state, next.options, next.correction);
      }
      if (!(error instanceof ProviderFunctionToolsRejectedException) || state.toolsRefused) {
        throw error;
      }
      this.logger.warn(
        `askModel: ${args.provider ?? 'provider'}/${args.model ?? 'model'} refused function tools - asking once more without them`,
      );
      if (args.provider !== undefined && args.model !== undefined) {
        this.toolLane?.recordRefusal(args.provider, args.model);
      }
      state.toolsRefused = true;
      this.noteOnce(state, PluginNoticeCode.NO_TOOLS);
      return ask(options);
    }
  }

  private correctionsAllowed(): number {
    return readChatSetting(
      this.settings,
      chatSettingsRegistry.settings.pluginCallCorrectionsPerTurn,
    );
  }

  /** The model named a tool, target or operation that was not offered. Nothing ran. */
  private isBadCall(error: unknown): error is BusinessException {
    return error instanceof BusinessException && REJECTED_CALL_CODES.has(error.code);
  }

  /**
   * The mistake goes back to the model so it can call again. After the last correction no tool may be called and it
   * answers from what it has, so one mistyped id never ends the answer (or a Compare lane) with a raw error.
   * Returns the options of the next call and what only that call is told.
   */
  private correctCall(
    args: PluginToolLoopArgs,
    state: PluginLoopRoundState,
    options: ExecutionOptions,
    error: BusinessException,
  ): { options: ExecutionOptions; correction: string } {
    this.logger.warn(
      `correctCall: ${args.provider ?? 'provider'}/${args.model ?? 'model'} made an invalid tool call (${error.code})`,
    );
    const again = state.corrections < this.correctionsAllowed();
    state.corrections += 1;
    if (!again) this.noteOnce(state, PluginNoticeCode.LIMIT_REACHED);
    const correction = `Your last tool call was not run: ${PLUGIN_CALL_REFUSED_TEXT.get(error.code) ?? ''} ${
      again
        ? 'Call it again using exactly the names and values the tool lists.'
        : 'No tool can be called any more. Answer without it and say what could not be read or done.'
    }`;
    return {
      options: again ? options : { ...options, toolChoice: ToolChoiceMode.NONE },
      correction,
    };
  }

  /**
   * A model that ran tools and then said nothing (gemini-2.5-flash-lite, live 2026-12-24) is asked once more for the
   * answer with tools off. Otherwise the empty reply fails the candidate and a dearer model redoes the whole turn.
   */
  private async answerIfSilent(
    args: PluginToolLoopArgs,
    state: PluginLoopRoundState,
    options: ExecutionOptions,
    catalog: PluginToolCatalog,
    response: LlmResponse,
  ): Promise<LlmResponse> {
    const { kind } = classifyModelTurn(response);
    const silent = kind === ModelTurnKind.EMPTY || kind === ModelTurnKind.REASONING_ONLY;
    // Stop: nobody will read a second answer, so none is paid for.
    if (!silent || state.records.length === 0 || isUserStopSignal(args.context.userStopSignal)) {
      return response;
    }
    state.context = this.withInstruction(state.context, PLUGIN_ANSWER_NOW_INSTRUCTION);
    return this.askModel(
      args,
      state,
      this.withCatalog(options, catalog.definitions, ToolChoiceMode.NONE),
    );
  }

  private async executeCalls(
    input: PluginExecuteCallsInput,
  ): Promise<Omit<ToolTurn, 'assistantText'>> {
    const { args, state, round, calls, byName, maxCallsPerTurn } = input;
    const results: ToolTurn['results'][number][] = [];
    for (const call of calls) {
      const tool = byName.get(call.nativeName);
      let result: PluginInvokeResult;
      if (isUserStopSignal(args.context.userStopSignal)) {
        // The user pressed Stop: nothing more runs, and nobody will read the answer.
        result = this.refusal('PLUGIN_STOPPED');
      } else if (tool === undefined) {
        result = this.refusal('PLUGIN_TOOL_NOT_OFFERED');
      } else if (state.callsMade >= maxCallsPerTurn) {
        result = this.refusal('PLUGIN_CALL_LIMIT');
        this.noteOnce(state, PluginNoticeCode.LIMIT_REACHED);
      } else {
        // A lane or candidate that ran out of time runs no further tool: nobody will read the answer.
        args.context.callAbortSignal?.throwIfAborted();
        state.callsMade += 1;
        // One place in the run for this call, kept for its resume after a yes (the same call, not a second one).
        const run = this.runTag(args, state, tool);
        result = await this.invoke(args, tool, { call, tainted: state.tainted, run });
        if (this.needsCard(result) && this.mayPause(args.context)) {
          result = await this.askUser(args, tool, call, result, { tainted: state.tainted, run });
        }
        // From here on an untrusted result is in the model context: a later non-READ
        // call this turn needs consent every time (the taint rule). The run's flag is raised too, so the
        // next step, lane or continuation of the same run starts tainted (N1).
        state.tainted = true;
        markTainted(state.context);
      }
      if (result.status === PluginInvokeStatus.CONSENT_REQUIRED) {
        this.noteOnce(state, PluginNoticeCode.CONSENT_NOT_AVAILABLE);
      }
      state.records.push(this.toRecord(call, tool, result, round));
      results.push({
        callId: call.callId,
        content: fencePluginResult({
          pluginSlug: tool?.pluginSlug ?? 'unknown',
          toolName: tool?.toolName ?? call.toolName,
          content: this.modelText(result, tool),
        }),
        isError: result.status !== PluginInvokeStatus.OK,
      });
    }
    return {
      calls: calls.map(toToolTurnCall),
      results,
    };
  }

  private async invoke(
    args: PluginToolLoopArgs,
    tool: ResolvedPluginTool,
    input: {
      call: NormalizedToolCall;
      tainted: boolean;
      run: PluginRunTag | undefined;
      resume?: ConsentResume;
    },
  ): Promise<PluginInvokeResult> {
    const { call, tainted, resume, run } = input;
    try {
      return await this.plugins.invoke({
        userId: args.context.userId,
        installId: tool.installId,
        toolName: tool.toolName,
        args: call.arguments,
        conversationId: args.threadId ?? '',
        messageId: args.messageId,
        surface: args.context.platformSurface ?? ChatSurface.CHAT,
        tainted,
        ...(run === undefined ? {} : { run }),
        ...(args.zeroRetention === true ? { zeroRetention: true } : {}),
        ...(resume === undefined
          ? {}
          : { callId: resume.callId, consentRequestId: resume.consentRequestId }),
      });
    } catch (error: unknown) {
      this.logger.warn(
        `invoke: ${tool.nativeName} failed — ${error instanceof Error ? error.message : 'unknown error'}`,
      );
      // A change whose answer never came back (a timeout, a cut connection) may have been made: not known (N4).
      return this.refusal(
        tool.riskLevel === 'READ' ? 'PLUGIN_SERVICE_UNAVAILABLE' : PLUGIN_RUN_OUTCOME_UNKNOWN_CODE,
      );
    }
  }

  /**
   * This call's place in the user request (the run ledger): the request's id, this loop, and how many calls of this
   * tool the loop has made. No id (a caller with no run) means no ledger, and the call's own approval stands.
   */
  private runTag(
    args: PluginToolLoopArgs,
    state: PluginLoopRoundState,
    tool: ResolvedPluginTool,
  ): PluginRunTag | undefined {
    const id = args.runId ?? args.messageId;
    if (id === undefined || id === '') return undefined;
    const key = `${tool.installId}:${tool.toolName}`;
    const ordinal = state.ordinals.get(key) ?? 0;
    state.ordinals.set(key, ordinal + 1);
    return { id: id.slice(0, PLUGIN_RUN_ID_MAX), owner: state.runOwner, ordinal };
  }

  /**
   * Whether this turn may wait on an approval card: only when the client said it can show one (`platformCards: true`,
   * what the web app sends, and what an edited or regenerated turn keeps from its original message). A client that
   * says nothing gets its answer at once, with the notice that the change was not made.
   */
  private mayPause(context: AssembledContext): boolean {
    return context.platformCards === true;
  }

  /** True when plugin-service raised a consent request this loop can park the turn on. */
  private needsCard(result: PluginInvokeResult): boolean {
    return (
      result.status === PluginInvokeStatus.CONSENT_REQUIRED &&
      result.consent !== undefined &&
      result.callId !== undefined &&
      this.consent !== undefined
    );
  }

  /**
   * The turn pauses here: the card is announced on the stream, the loop waits (bounded) for the
   * user's answer, and only a yes resumes the SAME call (same call id, the approved request id).
   * Deny, a timeout, or any trouble reaching plugin-service ends in a blocked result the model
   * is told about plainly. The call never runs without plugin-service spending the approval.
   */
  private async askUser(
    args: PluginToolLoopArgs,
    tool: ResolvedPluginTool,
    call: NormalizedToolCall,
    asked: PluginInvokeResult,
    again: { tainted: boolean; run: PluginRunTag | undefined },
  ): Promise<PluginInvokeResult> {
    const card = asked.consent;
    const callId = asked.callId;
    if (card === undefined || callId === undefined) return asked;
    // Too many answers already wait on a card: this change is not made, and the model says so.
    const slot = this.pauses === undefined ? noPauseSlot : this.pauses.enter(args.context.userId);
    if (slot === null) return this.blocked(PLUGIN_CONSENT_UNAVAILABLE_CODE);
    try {
      return await this.askAndResume(args, tool, call, { card, callId }, again);
    } finally {
      slot();
    }
  }

  private async askAndResume(
    args: PluginToolLoopArgs,
    tool: ResolvedPluginTool,
    call: NormalizedToolCall,
    asked: { card: PluginConsentCard; callId: string },
    again: { tainted: boolean; run: PluginRunTag | undefined },
  ): Promise<PluginInvokeResult> {
    const { card, callId } = asked;
    await this.announce(args, tool, card, undefined);
    const stop = args.context.userStopSignal;
    const answer = await this.awaitAnswer(args.context, card, args.zeroRetention === true);
    await this.announce(
      args,
      tool,
      card,
      answer === PLUGIN_STOPPED_WAIT || answer === PLUGIN_FAILED_WAIT
        ? PluginConsentState.EXPIRED
        : answer,
    );
    // The run or call behind this question is over (an agent run's Stop, a deadline): nothing more runs.
    args.context.callAbortSignal?.throwIfAborted();
    // Stop ends the wait, and an approval that comes after it runs nothing.
    if (answer === PLUGIN_STOPPED_WAIT || isUserStopSignal(stop))
      return this.refusal('PLUGIN_STOPPED');
    if (answer === PluginConsentState.APPROVED) {
      const resumed = await this.invoke(args, tool, {
        call,
        tainted: again.tainted,
        run: again.run,
        resume: { callId, consentRequestId: card.requestId },
      });
      // Asked again after a yes: a sibling lane of the same request spent this approval (N6).
      return resumed.status === PluginInvokeStatus.CONSENT_REQUIRED
        ? this.blocked(PLUGIN_CONSENT_USED_CODE)
        : resumed;
    }
    return this.blocked(this.blockCode(answer));
  }

  /** Polls plugin-service in slices until the user answers or the request's own deadline passes. */
  private async awaitAnswer(
    context: AssembledContext,
    card: PluginConsentCard,
    zeroRetention: boolean,
  ): Promise<PluginConsentState | typeof PLUGIN_STOPPED_WAIT | typeof PLUGIN_FAILED_WAIT> {
    const port = this.consent;
    if (port === undefined) return PluginConsentState.EXPIRED;
    const { userId, userStopSignal: stop, callAbortSignal } = context;
    // An agent run's Stop, like a deadline, arrives only on the call's own signal.
    const ended = stop === undefined ? callAbortSignal : withCallerAbort(stop, callAbortSignal);
    const deadline = Math.min(
      Date.parse(card.expiresAt) + PLUGIN_CONSENT_GRACE_MS,
      Date.now() +
        readChatSetting(this.settings, chatSettingsRegistry.settings.pluginApprovalMaxWaitSeconds) *
          MS_PER_SECOND,
    );
    for (let attempt = 0; attempt < PLUGIN_CONSENT_MAX_WAITS; attempt += 1) {
      if (isUserStopSignal(stop)) return PLUGIN_STOPPED_WAIT;
      const remaining = deadline - Date.now();
      if (!(remaining > 0)) return PluginConsentState.EXPIRED;
      try {
        const state = await abortable(
          port.wait({
            userId,
            requestId: card.requestId,
            waitMs: Math.min(remaining, PLUGIN_CONSENT_WAIT_SLICE_MS),
            ...(zeroRetention ? { zeroRetention: true } : {}),
          }),
          ended,
        );
        if (state !== PluginConsentState.PENDING) return state;
      } catch (error: unknown) {
        if (isUserStopSignal(stop)) return PLUGIN_STOPPED_WAIT;
        this.logger.warn(
          `consent wait failed, denying the call — ${error instanceof Error ? error.message : 'unknown error'}`,
        );
        return PLUGIN_FAILED_WAIT;
      }
    }
    return PluginConsentState.EXPIRED;
  }

  /** The card is announced to the web stream and, for an agent run, to its journal. */
  private async announce(
    args: PluginToolLoopArgs,
    tool: ResolvedPluginTool,
    card: PluginConsentCard,
    outcome: PluginConsentState | undefined,
  ): Promise<void> {
    await this.announceToRun(args, tool, card, outcome);
    // A private agent run has its own card; the web stream would keep a replay copy of the arguments.
    if (args.zeroRetention === true && args.context.approvalListener !== undefined) return;
    const threadId = args.threadId;
    if (this.stream === undefined || threadId === undefined || threadId === '') return;
    const payload = {
      requestId: card.requestId,
      pluginSlug: tool.pluginSlug,
      toolName: tool.toolName,
      toolTitle: tool.title,
      riskLevel: tool.riskLevel,
      argsPreview: card.argsPreview,
      expiresAt: card.expiresAt,
      options: card.options,
      messageId: args.messageId,
    };
    if (outcome === undefined) {
      this.stream.emitPluginConsentRequested(threadId, payload);
    } else {
      this.stream.emitPluginConsentResolved(threadId, { ...payload, outcome });
    }
  }

  /** A journal that refuses (the run was stopped) never changes the answer: the wait and the gate still decide. */
  private async announceToRun(
    args: PluginToolLoopArgs,
    tool: ResolvedPluginTool,
    card: PluginConsentCard,
    outcome: PluginConsentState | undefined,
  ): Promise<void> {
    const listener = args.context.approvalListener;
    if (listener === undefined) return;
    const app = args.context.pluginRefs?.find((ref) => ref.installId === tool.installId);
    try {
      await listener(
        outcome === undefined
          ? {
              type: 'app.approval.requested',
              payload: {
                requestId: card.requestId,
                appName: app?.label ?? tool.pluginSlug,
                toolName: tool.toolName,
                toolTitle: tool.title,
                riskLevel: tool.riskLevel,
                argsPreview: card.argsPreview,
                expiresAt: card.expiresAt,
                options: card.options,
              },
            }
          : { type: 'app.approval.resolved', payload: { requestId: card.requestId, outcome } },
      );
    } catch (error: unknown) {
      this.logger.warn(
        `announceToRun: approval event not journaled - ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }

  /** The code a blocked result carries for an answer that did not resume the call. */
  private blockCode(answer: PluginConsentState | typeof PLUGIN_FAILED_WAIT): string {
    switch (answer) {
      case PluginConsentState.DENIED: {
        return PLUGIN_CONSENT_DENIED_CODE;
      }
      case PluginConsentState.CONSUMED: {
        // Another answer of the same request already used this approval: the user said yes (N6).
        return PLUGIN_CONSENT_USED_CODE;
      }
      case PluginConsentState.EXPIRED: {
        return PLUGIN_CONSENT_EXPIRED_CODE;
      }
      default: {
        return PLUGIN_CONSENT_UNAVAILABLE_CODE;
      }
    }
  }

  private blocked(errorCode: string): PluginInvokeResult {
    return { status: PluginInvokeStatus.BLOCKED, truncated: false, durationMs: 0, errorCode };
  }

  private refusal(errorCode: string): PluginInvokeResult {
    return { status: PluginInvokeStatus.ERROR, truncated: false, durationMs: 0, errorCode };
  }

  private modelText(result: PluginInvokeResult, tool: ResolvedPluginTool | undefined): string {
    switch (result.status) {
      case PluginInvokeStatus.OK: {
        return result.content ?? '';
      }
      case PluginInvokeStatus.CONSENT_REQUIRED: {
        return PLUGIN_CONSENT_DECLINED_TEXT;
      }
      default: {
        if (result.errorCode === PLUGIN_CONSENT_DENIED_CODE) return PLUGIN_CONSENT_DENIED_TEXT;
        // A change whose effect is not known is never "did not run": it may have happened (N4).
        if (this.effectUnknown(result, tool)) return PLUGIN_RUN_OUTCOME_UNKNOWN_TEXT;
        const runText = PLUGIN_RUN_CODE_TEXT.get(result.errorCode ?? '');
        if (runText !== undefined) return runText;
        if (
          result.errorCode === PLUGIN_CONSENT_EXPIRED_CODE ||
          result.errorCode === PLUGIN_CONSENT_UNAVAILABLE_CODE
        ) {
          return PLUGIN_CONSENT_EXPIRED_TEXT;
        }
        const code = result.errorCode ?? result.status;
        return tool?.riskLevel === 'READ'
          ? `The tool did not run (${code}), ${PLUGIN_READ_FAILED_TEXT}`
          : `The tool did not run (${code}). Do not retry it; continue without it.`;
      }
    }
  }

  /** True for a change (not a READ) that plugin-service could not tell the effect of: a timeout, a cut, too large. */
  private effectUnknown(result: PluginInvokeResult, tool: ResolvedPluginTool | undefined): boolean {
    const code = result.errorCode ?? '';
    return (
      code === PLUGIN_RUN_OUTCOME_UNKNOWN_CODE ||
      (tool !== undefined && tool.riskLevel !== 'READ' && PLUGIN_UNKNOWN_EFFECT_CODES.has(code))
    );
  }

  private toRecord(
    call: NormalizedToolCall,
    tool: ResolvedPluginTool | undefined,
    result: PluginInvokeResult,
    round: number,
  ): PluginCallRecord {
    return {
      callId: call.callId,
      round,
      pluginSlug: tool?.pluginSlug ?? 'unknown',
      toolName: tool?.toolName ?? call.toolName,
      title: tool?.title ?? call.toolName,
      riskLevel: tool?.riskLevel ?? 'READ',
      status: result.status,
      durationMs: result.durationMs,
      truncated: result.truncated,
      ...(result.errorCode === undefined ? {} : { errorCode: result.errorCode }),
      ...(result.status === PluginInvokeStatus.OK && result.content !== undefined
        ? { resultExcerpt: pluginResultExcerpt(result.content) }
        : {}),
    };
  }

  private noteOnce(state: PluginLoopRoundState, code: PluginNoticeCode): void {
    if (!state.notices.some((notice) => notice.code === code)) {
      state.notices.push({ code });
    }
  }

  private withCatalog(
    options: ExecutionOptions,
    definitions: readonly ToolDefinitionDto[],
    toolChoice: ToolChoiceMode,
  ): ExecutionOptions {
    return { ...options, toolCatalog: definitions, toolChoice };
  }

  private withToolInstructions(context: AssembledContext, systemBlock: string): AssembledContext {
    const block = [
      systemBlock.trim(),
      PLUGIN_UNTRUSTED_RESULTS_INSTRUCTION,
      PLATFORM_REPORT_INSTRUCTION,
    ]
      .filter((part) => part.length > 0)
      .join('\n\n');
    return this.withInstruction(context, block);
  }

  private withInstruction(context: AssembledContext, block: string): AssembledContext {
    const existing = context.systemPrompt;
    return {
      ...context,
      systemPrompt: existing === null || existing.length === 0 ? block : `${existing}\n\n${block}`,
    };
  }

  private async plainAnswer(
    args: PluginToolLoopArgs,
    base: AssembledContext,
    options: ExecutionOptions,
    notices: readonly PluginNotice[],
  ): Promise<LlmResponse> {
    const response = await args.callModel({ round: 0, context: base, options });
    // No tool was offered, so nothing changed, whatever the answer says.
    recordPluginCalls(base, []);
    return { ...response, pluginNotices: notices, platformNoChange: true };
  }

  private finish(response: LlmResponse, state: PluginLoopRoundState): LlmResponse {
    // What this loop ran goes on the run's flag too, so a lab stores it on its one final answer (N1).
    recordPluginCalls(state.context, state.records);
    return {
      ...response,
      // Calls the last round asked for are never run: the answer is what is returned.
      toolCalls: undefined,
      finishedForTools: false,
      pluginCalls: state.records,
      ...(platformChangeMayHaveRun(state.records) ? {} : { platformNoChange: true as const }),
      ...(platformReadFailed(state.records) ? { platformReadFailed: true as const } : {}),
      ...(state.notices.length === 0 ? {} : { pluginNotices: state.notices }),
      ...answerSegmentsField(state.segments),
    };
  }
}
