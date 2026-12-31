import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { CachedSettingsReader } from '@claw/shared-settings';
import { EventPattern, PaygSurface, TokenLedgerContext } from '@claw/shared-types';

import {
  BusinessException,
  EntityNotFoundException,
  ProviderFunctionToolsRejectedException,
  RuntimeRunStoppedException,
} from '../../../common/errors';
import { MessageRole, RoutingMode } from '../../../generated/prisma';
import { ChatThreadsRepository } from '../../chat-threads/repositories/chat-threads.repository';
import {
  RUNTIME_V2_ANNOUNCED_AFTER_TOOLS_MESSAGE,
  RUNTIME_V2_ANNOUNCED_WITHOUT_ACTING_CODE,
  RUNTIME_V2_ANNOUNCED_WITHOUT_ACTING_MESSAGE,
  RUNTIME_V2_BUDGET_EXHAUSTED_CODE,
  RUNTIME_V2_BUDGET_EXHAUSTED_MESSAGE,
  RUNTIME_V2_EMPTY_RESPONSE_CODE,
  RUNTIME_V2_TRANSIENT_PROVIDER_CODE,
  RUNTIME_V2_UNREPAIRABLE_REQUEST_CODE,
  RUNTIME_V2_UNREPAIRABLE_REQUEST_MESSAGE,
} from '../constants/runtime-v2-failure.constants';
import { RUNTIME_V2_NO_TOOLS_REPAIR_INSTRUCTION } from '../constants/runtime-v2-model-output.constants';
import { RUNTIME_V2_ACTIVE_TTL_SECONDS } from '../constants/runtime-v2-run.constants';
import { RUN_INTERRUPTED_MESSAGE } from '../constants/background-run.constants';
import { TURN_INTERRUPTED_CODE } from '../constants/turn-charge.constants';
import type { RuntimeV2Preview } from '../types/runtime-v2-preview.types';
import { RuntimeV2PreviewManager } from './runtime-v2-preview.manager';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { isTrivialUserText } from '../utilities/attachment-only-turn.utility';
import { redactArchivePasswords } from '../utilities/archive-password.utility';
import { localOnlyTurnOf, runInLocalOnlyScope } from '../utilities/local-only-turn.utility';
import { RuntimeV2RequestHelperManager } from './runtime-v2-request-helper.manager';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import {
  PAYG_WORKFLOW_CODING_AGENT,
  PAYG_WORKFLOW_CODING_AGENT_REPAIR,
} from '../constants/payg.constants';
import { type RuntimeResultDto, toolInvocationSchema } from '../dto/runtime-v2.dto';
import { ChatMessagesRepository } from '../repositories/chat-messages.repository';
import { RuntimeV2Store } from '../repositories/runtime-v2.store';
import type { MessageRoutedData } from '../types/execution.types';
import type { RuntimeV2BoundInput } from '../types/runtime-v2-store.types';
import type { RuntimeV2ModelTurn } from '../types/runtime-v2-turn.types';
import type { LiveTurn } from '../types/turn-shutdown.types';
import { TurnAbandonedError } from '../utilities/turn-charge.utility';
import { assertNotPrivacyRefused } from '../utilities/privacy-first-refusal.utility';
import {
  createRuntimeV2Identity,
  createRuntimeV2PaidCallId,
} from '../utilities/runtime-v2-identity.utility';
import {
  delay,
  transientProviderBackoffMs,
} from '../utilities/runtime-v2-provider-failure.utility';
import {
  buildRuntimeV2ToolRequestRecord,
  buildRuntimeV2ToolResultRecord,
} from '../utilities/runtime-v2-transcript.utility';
import {
  assertRuntimeV2CallNotCut,
  assertRuntimeV2TurnAnswered,
  excerpt,
  isRuntimeV2AccessRefusal,
  repairAttemptsFor,
  repairDiagnosis,
  repairGuidance,
  runtimeV2TerminalReason,
  runtimeV2TerminalStatus,
} from '../utilities/runtime-v2-failure.utility';
import {
  asksToContinue,
  buildRuntimeV2ModelInstruction,
  isAutoContinueRead,
  isCapabilityDenial,
  isHollowCompletion,
  isUnfulfilledIntent,
  isUnfulfilledIntentAfterTools,
  parseRuntimeV2ModelOutput,
  reportsFinishedWork,
  RUNTIME_V2_CAPABILITY_CORRECTION_INSTRUCTION,
  RUNTIME_V2_CONTINUE_CORRECTION_INSTRUCTION,
  RUNTIME_V2_INTENT_CORRECTION_ATTEMPTS,
  RUNTIME_V2_INTENT_CORRECTION_INSTRUCTION,
  waitsForTheUser,
} from '../utilities/runtime-v2-model-output.utility';
import { runtimeV2Narration } from '../utilities/runtime-v2-model-events.utility';
import {
  findRequestedDefinition,
  readOnlyRefusedFailure,
  refuseNonReadInvocation,
} from '../utilities/runtime-v2-read-only.utility';
import { RuntimeV2ReadOnlyRefusal } from '../utilities/runtime-v2-read-only-refusal.error';
import type { RuntimeV2RunCarriers } from '../types/runtime-v2-run-carriers.types';
import {
  readRunCarriers,
  withRunReadOnly,
  workspaceContextPart,
} from '../utilities/runtime-v2-run-carriers.utility';
import {
  runtimeLinkText,
  runtimeOutsideMetaPart,
  withRuntimeFileNotes,
} from '../utilities/runtime-v2-outside-reading.utility';
import { runWithTurnEffort } from '../utilities/turn-effort.utility';
import { withResearchNote } from '../utilities/runtime-v2-research.utility';
import { normaliseCitationMarkers, toStoredCitations } from '../utilities/stored-citations.utility';
import { RuntimeV2ChatTurnManager } from './runtime-v2-chat-turn.manager';
import type { RuntimeV2FirstTurn } from '../types/runtime-v2-chat-turn.types';
import { RuntimeV2OutsideReadingManager } from './runtime-v2-outside-reading.manager';
import { RuntimeV2ResearchManager } from './runtime-v2-research.manager';
import {
  runtimeV2OutputFromNativeCalls,
  runtimeV2TurnExecutionOptions,
  settleNativeTurn,
} from '../utilities/runtime-v2-native-tools.utility';
import { RUNTIME_V2_FIRST_TURN_STEP_KEY } from '../constants/runtime-v2-run-totals.constants';
import { RuntimeV2StepUsageStore } from '../repositories/runtime-v2-step-usage.store';
import { RuntimeV2InputLimitService } from '../services/runtime-v2-input-limit.service';
import { ModelTurnKind } from '../enums/model-turn-kind.enum';
import { classifyModelTurn } from '../utilities/model-turn.utility';
import { LONG_OUTPUT_MAX_ROUNDS } from '../constants/long-input.constants';
import { buildTruncationMetaPart } from '../utilities/answer-outcome-metadata.utility';
import { continuationOf, isCutFile, joinWritten } from '../utilities/written-content.utility';
import { RuntimeV2ToolLaneService } from '../services/runtime-v2-tool-lane.service';
import type { ExecutionOptions } from '../types/execution-options.types';
import { buildAgentUsageEvent } from '../utilities/agent-usage-event.utility';
import { runTotalsMetadata } from '../utilities/runtime-v2-run-totals.utility';
import {
  currentStepScope,
  nextStepField,
  runWithStepScope,
} from '../utilities/runtime-v2-step-scope.utility';
import { withCallDeadline } from '../utilities/call-deadline.utility';
import type { PaygCallOptions } from '../types/payg.types';
import { RuntimeV2RunStopService } from '../services/runtime-v2-run-stop.service';
import { AccessControlService } from '../services/access-control.service';
import { ChatExecutionManager } from './chat-execution.manager';
import { NativeToolCatalogManager } from './native-tool-catalog.manager';
import { ContextAssemblyManager } from './context-assembly.manager';
import { ChatContextGatewayManager } from './chat-context-gateway.manager';
import { ChatSurface } from '../../../common/enums/chat-surface.enum';
import { RUNTIME_V2_OUTPUT_RESERVE_TOKENS } from '../constants/runtime-v2-transcript.constants';
import type { RuntimeThreadContext } from '../types/runtime-thread-context.types';
import {
  runtimeV2ContinuationFileIds,
  runtimeV2ResultFilesNote,
} from '../utilities/runtime-v2-result-files.utility';
import type { JsonObject } from '../../../common/types/database-json.types';

@Injectable()
export class RuntimeV2LoopManager {
  private readonly logger = new Logger(RuntimeV2LoopManager.name);

  /** Decides nothing of its own: asks what the request builders will do with this run's tools. */
  private readonly toolCatalogs = new NativeToolCatalogManager();
  private previews?: RuntimeV2PreviewManager;

  constructor(
    private readonly messages: ChatMessagesRepository,
    private readonly threads: ChatThreadsRepository,
    private readonly store: RuntimeV2Store,
    private readonly chatContextGateway: ChatContextGatewayManager,
    private readonly execution: ChatExecutionManager,
    private readonly access: AccessControlService,
    // Optional so hand-built specs keep their shape. Absent: no usage event.
    @Optional() private readonly rabbit?: RabbitMQService,
    // Optional for the same reason; the module spec pins it as a provider.
    @Optional() private readonly runStop?: RuntimeV2RunStopService,
    // Optional so hand-built specs keep their shape; without it the registry defaults apply (rule 76).
    @Optional() private readonly settings?: CachedSettingsReader,
    // Optional for the same reason. Absent: no step is recorded and no totals are stored.
    @Optional() private readonly stepUsage?: RuntimeV2StepUsageStore,
    // Optional for the same reason. Absent: the provider table alone decides how the tools travel.
    @Optional() private readonly toolLane?: RuntimeV2ToolLaneService,
    // Optional for the same reason; the module spec pins it as a provider. Absent: no research.
    @Optional() private readonly research?: RuntimeV2ResearchManager,
    // Optional for the same reason. Absent: the plan's input limit is left to the server's refusal.
    @Optional() private readonly inputLimit?: RuntimeV2InputLimitService,
    // Optional for the same reason. Absent: a chat question is answered as any other run.
    @Optional() private readonly chatTurn?: RuntimeV2ChatTurnManager,
    // Optional for the same reason. Absent: the first turn carries the user's words alone.
    @Optional() private readonly requestHelper?: RuntimeV2RequestHelperManager,
    // Optional for the same reason. Absent: no link and no large file is read for a run.
    @Optional() private readonly outsideReading?: RuntimeV2OutsideReadingManager,
  ) {}

  async tryHandleRouted(payload: MessageRoutedData, live?: LiveTurn): Promise<boolean> {
    let binding: RuntimeV2BoundInput;
    try {
      binding = await this.store.resolveMessageBinding({
        messageId: payload.messageId,
        threadId: payload.threadId,
        provider: payload.selectedProvider,
        model: payload.selectedModel,
        ttlSeconds: RUNTIME_V2_ACTIVE_TTL_SECONDS,
      });
    } catch (error: unknown) {
      if (error instanceof BusinessException && error.code === 'RUNTIME_RUN_NOT_FOUND')
        return false;
      throw error;
    }

    try {
      await this.atRunEffort(binding, () =>
        runWithStepScope(RUNTIME_V2_FIRST_TURN_STEP_KEY, () =>
          this.executeClaimedRun(binding, payload, live),
        ),
      );
    } catch (error: unknown) {
      // Stop can end the run before the claim does: there is nothing to answer.
      if (!(await this.endedByStop(binding, error))) throw error;
    }
    return true;
  }

  /** Runs a turn at the effort the run was started with; an unreadable first message means the default. */
  private async atRunEffort<T>(binding: RuntimeV2BoundInput, work: () => Promise<T>): Promise<T> {
    const effort = await this.runCarriers(binding).then(
      (carriers) => carriers.effortProfile,
      () => undefined,
    );
    return runWithTurnEffort(effort, work);
  }

  /**
   * True when `error` only says the run is already over: Stop aborted or
   * refused the call, or ended the run while the answer was being written, so
   * the journal refused the write. The run has its terminal event already.
   */
  private async endedByStop(binding: RuntimeV2BoundInput, error: unknown): Promise<boolean> {
    if (error instanceof RuntimeRunStoppedException) return true;
    try {
      const over = await this.store.hasRunEnded(binding);
      if (over) {
        this.logger.log(`endedByStop: run ${binding.runId} ended while it was being worked on`);
      }
      return over;
    } catch {
      // The run state cannot be read: the original error is the one to report.
      return false;
    }
  }

  async continueAfterResult(
    binding: RuntimeV2BoundInput,
    command: RuntimeResultDto,
  ): Promise<void> {
    if (binding.claimId === undefined) {
      throw new BusinessException(
        'Runtime continuation has no active claim',
        'RUNTIME_CLAIM_MISSING',
        HttpStatus.CONFLICT,
      );
    }
    const thread = await this.threads.findById(binding.threadId);
    if (thread?.userId !== binding.ownerId) {
      throw new EntityNotFoundException('ChatThread', binding.threadId);
    }
    const claimId = binding.claimId;
    try {
      await this.atRunEffort(binding, () =>
        runWithStepScope(command.idempotencyKey, () =>
          this.continueClaimedRun(binding, command, thread, claimId),
        ),
      );
    } catch (error: unknown) {
      // Stop already ended the run with `run.cancelled`: the result was accepted,
      // there is nothing to write and nothing went wrong.
      if (await this.endedByStop(binding, error)) return;
      // Any failure here used to escape as a bare HTTP error while the run
      // stayed active with no terminal event, so the client sat on a stream
      // that would never produce anything again — the agent simply stopped. A
      // provider returning empty content did exactly that. Ending the run with
      // the cause is what turns a hang into something the user can read.
      // EDGE CASE E6. Credit running out ends the run as `paused`; everything
      // else, a used-up quota window included, as `failed`, each carrying its
      // own machine code. Both are END states: nothing resumes a run.
      await this.store.terminalize({
        ...binding,
        claimId: binding.claimId,
        idempotencyKey: `${command.idempotencyKey}:continuation-failed`,
        status: runtimeV2TerminalStatus(error),
        completedAt: new Date().toISOString(),
        reason: runtimeV2TerminalReason(error),
      });
      throw error;
    }
  }

  private async continueClaimedRun(
    binding: RuntimeV2BoundInput,
    command: RuntimeResultDto,
    thread: RuntimeThreadContext,
    claimId: string,
  ): Promise<void> {
    // Close the current request in chronological order before assembling the
    // next model turn. When the result was written afterwards, every prompt
    // ended with an apparently unanswered request while its result appeared at
    // the start of the system prompt. Models then repeated the same reads.
    // The bounded transcript copy preserves causality; the full system copy
    // below preserves the complete result payload.
    await this.recordToolResult(binding, command);
    const runtimeContext = await this.buildContinuationContext(binding, command, thread);
    // Through the repair path, exactly like the first turn. Continuations used
    // to parse the reply inline, outside any try, so a model that asked for a
    // tool outside the admitted catalog — an ordinary mistake the repair turn
    // exists to correct — threw straight out of the loop. Fourteen tool steps
    // into a run that was going well, the user was shown "Internal server
    // error" and the work was lost.
    const first = await this.callWithRepair(binding, runtimeContext, RoutingMode.MANUAL_MODEL);
    // A continuation is exactly where "I'll now read the next file" appears,
    // and accepting it ended the task one step in while reporting success.
    const { response, output } = await this.turnWithDriftCorrection(
      binding,
      runtimeContext,
      RoutingMode.MANUAL_MODEL,
      first,
    );
    if (output.kind === 'tool') {
      await this.publishNarration(binding, claimId, response.content);
      const invocation = this.newToolInvocation(
        binding,
        output,
        command.result.continuation.nextTurnId,
      );
      await this.recordToolRequest(binding, invocation);
      await this.admitOrEndExhaustedRun(binding, command, invocation, claimId);
      return;
    }
    const chat = (await this.chatTurn?.open(binding)) ?? null;
    const answer = await this.completeAnswer(
      binding,
      runtimeContext,
      RoutingMode.MANUAL_MODEL,
      response,
      output.content,
      chat !== null,
    );
    await this.finishContinuation(
      binding,
      command,
      answer.content,
      answer.response,
      claimId,
      answer.metadata,
    );
  }

  /** How many of the newest rows one coding-agent step reads (a tunable setting). */
  private agentHistoryMessages(): number {
    return readChatSetting(this.settings, chatSettingsRegistry.settings.agentHistoryMessages);
  }

  /**
   * Newest rows of the thread for a continuation, oldest first. The run's own
   * task is always in it: a long tool trail would otherwise push it out and
   * the model would continue with no question in view.
   */
  private async continuationHistory(
    binding: RuntimeV2BoundInput,
  ): Promise<Parameters<ContextAssemblyManager['assemble']>[1]> {
    const limit = this.agentHistoryMessages();
    const recent = await this.messages.findRecentByThreadId(binding.threadId, limit);
    const window = [...recent].reverse();
    if (window.some((message) => message.id === binding.messageId)) return window;
    const origin = await this.messages.findById(binding.messageId);
    return origin === null ? window : [origin, ...window.slice(-(limit - 1))];
  }

  /**
   * Assembles the context for a continuation turn.
   *
   * The recent thread carries a bounded, chronological transcript including
   * the current result. The injected result below is the FULL, unbounded copy
   * of that step so truncating its durable transcript record loses no evidence.
   */
  private async buildContinuationContext(
    binding: RuntimeV2BoundInput,
    command: RuntimeResultDto,
    _thread: RuntimeThreadContext,
  ): Promise<Awaited<ReturnType<ContextAssemblyManager['assemble']>>> {
    const history = await this.continuationHistory(binding);
    const carriers = await this.runCarriers(binding);
    // The same gateway a chat turn uses. It carries the two things this loop
    // used to lose: the thread's own settings (so "use relevant previous
    // chats" means the same here as in chat) and the model's REAL context
    // window — without which a 200k-window model was budgeted at the
    // conservative default and history was discarded there was room for.
    const { context } = await this.chatContextGateway.build({
      userId: binding.ownerId,
      threadId: binding.threadId,
      surface: ChatSurface.AGENT,
      historyLimit: this.agentHistoryMessages(),
      // Keeps the task in the context however long the tool trail gets.
      pinnedMessageId: binding.messageId,
      provider: binding.provider,
      model: binding.model,
      maxOutputTokens: RUNTIME_V2_OUTPUT_RESERVE_TOKENS,
      crossThreadMaxTokens: readChatSetting(
        this.settings,
        chatSettingsRegistry.settings.agentOtherChatsMaxTokens,
      ),
      routingMode: RoutingMode.MANUAL_MODEL,
      // F030: images the tool returned ride the ordinary attachment path. The
      // tool-result message is the last user-role turn, so a seeing lane gets
      // the bytes on it and a blind lane gets the honest no-vision note.
      ...runtimeV2ContinuationFileIds(history, command.result.fileIds),
      ...workspaceContextPart(carriers),
    });
    const noted = withRuntimeFileNotes(context, carriers.fileNotes);
    const resultDocument = JSON.stringify({
      status: command.result.status,
      structured: command.result.structured ?? null,
      modelText: command.result.modelText ?? null,
      error: command.result.error ?? null,
    });
    return {
      ...withRunReadOnly(noted, carriers),
      systemPrompt: [
        withResearchNote(noted, carriers).systemPrompt,
        await this.modelInstruction(binding),
      ]
        .filter((value): value is string => value !== null)
        .join('\n\n'),
      // Differs on every turn, so it stays out of the cached prefix.
      systemPromptTail: [
        `The trusted executor returned this redacted tool result: ${resultDocument}`,
        runtimeV2ResultFilesNote(command.result.fileIds),
      ]
        .filter((value): value is string => value !== null)
        .join('\n\n'),
    };
  }

  /** The final answer made whole, with the metadata it is stored under. */
  private async completeAnswer(
    binding: RuntimeV2BoundInput,
    runtimeContext: Awaited<ReturnType<ContextAssemblyManager['assemble']>>,
    routingMode: string,
    response: Awaited<ReturnType<ChatExecutionManager['callProvider']>>,
    content: string,
    isChat: boolean,
  ): Promise<{
    response: Awaited<ReturnType<ChatExecutionManager['callProvider']>>;
    content: string;
    metadata: Record<string, unknown>;
  }> {
    const answer = await this.continueCutAnswer(
      binding,
      runtimeContext,
      routingMode,
      response,
      content,
    );
    // The numbered sources this context showed the model, as chat stores them: a client links `[n]` through them.
    const citations = toStoredCitations(runtimeContext.researchEvidence);
    return {
      ...answer,
      content: normaliseCitationMarkers(answer.content, citations.length),
      metadata: {
        ...(citations.length > 0 ? { citations } : {}),
        ...buildTruncationMetaPart(answer.response),
        ...runtimeOutsideMetaPart(runtimeContext),
        ...(isChat
          ? await this.chatTurn?.metadataOf(binding.threadId, answer.response, runtimeContext)
          : {}),
      },
    };
  }

  /**
   * A final answer stopped by the output limit is asked to go on, at most
   * LONG_OUTPUT_MAX_ROUNDS times, and the parts are published as one text.
   * Every round is an ordinary paid call: billed, usage reported, one step.
   * When a round fails or is refused, says nothing, is stopped or calls tools,
   * what was written is kept. The returned finish reason then still says
   * `length`, and `buildTruncationMetaPart` flags the stored answer from it.
   */
  private async continueCutAnswer(
    binding: RuntimeV2BoundInput,
    runtimeContext: Awaited<ReturnType<ContextAssemblyManager['assemble']>>,
    routingMode: string,
    response: Awaited<ReturnType<ChatExecutionManager['callProvider']>>,
    content: string,
  ): Promise<{
    response: Awaited<ReturnType<ChatExecutionManager['callProvider']>>;
    content: string;
  }> {
    let answer = { response, content };
    for (let round = 0; round < LONG_OUTPUT_MAX_ROUNDS && isCutFile(answer.response); round += 1) {
      const anchor = runtimeContext.threadMessages.at(-1);
      if (anchor === undefined) break;
      let next: Awaited<ReturnType<ChatExecutionManager['callProvider']>>;
      try {
        next = await this.callRuntimeProvider(
          binding,
          continuationOf(runtimeContext, anchor, answer.content),
          routingMode,
        );
      } catch (error: unknown) {
        // A Stop ends the run elsewhere; anything else keeps the part we have.
        if (error instanceof RuntimeRunStoppedException) throw error;
        this.logger.warn(
          `continueCutAnswer: run ${binding.runId} kept a cut answer: ${error instanceof Error ? error.name : 'UnknownError'}`,
        );
        break;
      }
      // The model went back to the tools instead of going on: the cut text is
      // what it meant to say, and a tool round from here would lose the answer.
      // An empty or stopped round adds nothing and must not clear the cut flag.
      const turn = classifyModelTurn(next);
      if (turn.kind === ModelTurnKind.CANCELLED || turn.toolCalls.length > 0 || !turn.hasText)
        break;
      const joined: typeof next = {
        ...joinWritten(answer.response, next),
        // The stored input count is the size of the model's window, so the last call's.
        inputTokens: next.inputTokens,
        ...(next.paygClamped === true ? { paygClamped: true } : {}),
      };
      answer = { response: joined, content: joined.content };
    }
    return answer;
  }

  /** Publishes the answer to the journal, stores it, then ends the run. */
  private async finishContinuation(
    binding: RuntimeV2BoundInput,
    command: RuntimeResultDto,
    content: string,
    response: Awaited<ReturnType<ChatExecutionManager['callProvider']>>,
    claimId: string,
    extra: Record<string, unknown> = {},
  ): Promise<void> {
    // The continuation path is the one a coding agent actually finishes on:
    // the model called tools, got results, and is now answering. Its answer
    // needs publishing to the journal BEFORE terminalizing, so a client reading
    // by cursor receives the text ahead of `run.completed`. It also comes before
    // the stored reply: a run Stop already ended refuses it, so nothing is saved.
    await this.store.appendModelOutput({
      ...binding,
      claimId,
      idempotencyKey: `${command.idempotencyKey}:continuation-output`,
      turnId: command.result.continuation.nextTurnId ?? createRuntimeV2Identity('turn'),
      text: content,
    });
    await this.messages.create({
      threadId: binding.threadId,
      role: MessageRole.ASSISTANT,
      content,
      provider: response.provider,
      model: response.model,
      ...(response.inputTokens === undefined ? {} : { inputTokens: response.inputTokens }),
      ...(response.outputTokens === undefined ? {} : { outputTokens: response.outputTokens }),
      latencyMs: response.latencyMs,
      usedFallback: false,
      metadata: { ...extra, ...(await this.answerMetadata(binding)) } as JsonObject,
    });
    await this.store.terminalize({
      ...binding,
      claimId,
      idempotencyKey: `${command.idempotencyKey}:continuation-terminal`,
      status: 'completed',
      completedAt: new Date().toISOString(),
    });
  }

  /** Keeps what the model said beside its tool request; a bare request publishes nothing. */
  private async publishNarration(
    binding: RuntimeV2BoundInput,
    claimId: string,
    content: string,
  ): Promise<void> {
    const text = runtimeV2Narration(content);
    if (text === '') return;
    await this.store.appendNarration({
      ...binding,
      claimId,
      idempotencyKey: createRuntimeV2Identity('model-narration'),
      turnId: createRuntimeV2Identity('turn'),
      text,
    });
  }

  private newToolInvocation(
    binding: RuntimeV2BoundInput,
    output: Extract<RuntimeV2ModelTurn['output'], { kind: 'tool' }>,
    turnId: string | undefined,
  ): ReturnType<typeof toolInvocationSchema.parse> {
    return toolInvocationSchema.parse({
      schemaVersion: '2.0',
      invocationId: createRuntimeV2Identity('invocation'),
      runId: binding.runId,
      turnId,
      toolName: output.toolName,
      toolVersion: output.toolVersion,
      operation: output.operation,
      arguments: output.arguments,
      targetId: output.targetId,
      epochs: binding.epochs,
      idempotencyKey: createRuntimeV2Identity('invocation-key'),
      requestedAt: new Date().toISOString(),
    });
  }

  /**
   * Writes the agent's own actions into the thread so it can see them again.
   *
   * A continuation turn reads the recent thread and nothing else, and neither
   * half of a tool exchange was ever stored — so the model saw the user's
   * prompt, one injected result, and no trace of what it had already done. It
   * re-planned from scratch every turn and reissued the same calls: one run had
   * its answer after two calls and then repeated that pair seven more times
   * until the budget died, answering nothing.
   *
   * Both halves are stored under the TOOL role. `mapRole` sends TOOL to the
   * provider as a system turn, so the model reads the trail in order, while the
   * UI labels it "Tool" rather than letting raw JSON pose as an assistant
   * answer.
   */
  private async recordToolRequest(
    binding: RuntimeV2BoundInput,
    invocation: ReturnType<typeof toolInvocationSchema.parse>,
  ): Promise<void> {
    await this.messages.create({
      threadId: binding.threadId,
      role: MessageRole.TOOL,
      content: buildRuntimeV2ToolRequestRecord(invocation),
      provider: binding.provider,
      model: binding.model,
      usedFallback: false,
      metadata: {
        runtimeV2: {
          runId: binding.runId,
          generation: binding.generation,
          invocationId: invocation.invocationId,
          kind: 'tool-request',
        },
      },
    });
  }

  private async recordToolResult(
    binding: RuntimeV2BoundInput,
    command: RuntimeResultDto,
  ): Promise<void> {
    await this.messages.create({
      threadId: binding.threadId,
      role: MessageRole.TOOL,
      content: buildRuntimeV2ToolResultRecord(
        command.result,
        readChatSetting(this.settings, chatSettingsRegistry.settings.agentToolResultMaxChars),
      ),
      provider: binding.provider,
      model: binding.model,
      usedFallback: false,
      metadata: {
        runtimeV2: {
          runId: binding.runId,
          generation: binding.generation,
          invocationId: command.result.invocationId,
          kind: 'tool-result',
          ...(command.result.fileIds === undefined ? {} : { fileIds: command.result.fileIds }),
        },
      },
    });
  }

  /**
   * Admits the next tool call, or ends the run when its budget is spent.
   *
   * Once admission reports an exhausted budget, no further invocation can ever
   * be admitted for this run. Letting that denial escape as a bare 409 left the
   * run `active` with no terminal event, so a client sat on a stream that would
   * never produce another thing: the agent stopped mid-task with no answer and
   * no error. In a 100-run sweep this was every remaining failure — 10 of 12,
   * all of them multi-step tasks that spent their tool calls before answering.
   *
   * Terminalizing turns the dead end into a terminal event the client can
   * render, and the reason says the budget ran out rather than leaving the user
   * to guess. Any other denial is still a real fault and is re-thrown.
   */
  private async admitOrEndExhaustedRun(
    binding: RuntimeV2BoundInput,
    command: RuntimeResultDto,
    invocation: ReturnType<typeof toolInvocationSchema.parse>,
    claimId: string,
  ): Promise<void> {
    try {
      await this.store.admitInvocation({ ...binding, invocation });
    } catch (error: unknown) {
      if (
        !(error instanceof BusinessException) ||
        error.code !== RUNTIME_V2_BUDGET_EXHAUSTED_CODE
      ) {
        throw error;
      }
      await this.store.terminalize({
        ...binding,
        claimId,
        idempotencyKey: `${command.idempotencyKey}:budget-terminal`,
        status: 'failed',
        completedAt: new Date().toISOString(),
        reason: {
          code: RUNTIME_V2_BUDGET_EXHAUSTED_CODE,
          message: RUNTIME_V2_BUDGET_EXHAUSTED_MESSAGE,
        },
      });
    }
  }

  // Runtime 2.1 §7.4 drift correction. A capability denial is only false when the admitted catalog
  // actually granted that authority, and only before any tool has run in this turn. Correct exactly
  // once; a second denial fails the run rather than persisting a lie as a completed answer.
  private async correctCapabilityDrift(
    binding: RuntimeV2BoundInput,
    runtimeContext: Awaited<ReturnType<ContextAssemblyManager['assemble']>>,
    routingMode: string,
  ): Promise<RuntimeV2ModelTurn> {
    const turn = await this.correctDrift(
      binding,
      runtimeContext,
      routingMode,
      RUNTIME_V2_CAPABILITY_CORRECTION_INSTRUCTION,
    );
    if (turn.output.kind === 'final' && isCapabilityDenial(turn.output.content)) {
      throw new BusinessException(
        'The model denied a capability the admitted tool catalog grants.',
        'MODEL_CAPABILITY_DRIFT',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }
    return turn;
  }

  /**
   * Asks once more when the model announced work and then stopped.
   *
   * A model that announces again after being told the loop exists has not
   * answered the request, and storing that as a completed answer is the silent
   * stop users report: the panel shows "I'll start by…" and the task is over.
   * Failing with the model's own words is honest and actionable.
   */
  private async correctUnfulfilledIntent(
    binding: RuntimeV2BoundInput,
    runtimeContext: Awaited<ReturnType<ContextAssemblyManager['assemble']>>,
    routingMode: string,
  ): Promise<RuntimeV2ModelTurn> {
    return this.correctDrift(
      binding,
      runtimeContext,
      routingMode,
      RUNTIME_V2_INTENT_CORRECTION_INSTRUCTION,
    );
  }

  /**
   * One model turn, retried once when the provider returns nothing at all.
   *
   * An empty completion used to kill the run outright, discarding work already
   * done — a tool had executed and its result was in hand when the continuation
   * came back empty. Emptiness is usually transient, so the turn is asked for
   * again before the run is given up.
   */
  private async callRuntimeProvider(
    binding: RuntimeV2BoundInput,
    runtimeContext: Parameters<ChatExecutionManager['callProvider']>[2],
    routingMode: string,
  ): Promise<Awaited<ReturnType<ChatExecutionManager['callProvider']>>> {
    // Both retry counts are registry settings, read when the turn starts (rule 76).
    const { runtimeV2EmptyResponseRetries, runtimeV2TransientProviderRetries } =
      chatSettingsRegistry.settings;
    const emptyRetries = readChatSetting(this.settings, runtimeV2EmptyResponseRetries);
    const transientRetries = readChatSetting(this.settings, runtimeV2TransientProviderRetries);
    for (let attempt = 0; ; attempt += 1) {
      try {
        // One reservation PER PAID CALL, not one per run. A supervised run is a
        // sequence of independently paid completions whose transcript grows
        // every turn, so the later ones are the expensive ones; a single
        // up-front hold would have to cover a length nobody can predict. The
        // chokepoint gates each of these calls on the token quota too.
        const response = await this.paidCall(binding, runtimeContext, routingMode, {
          surface: PaygSurface.CODING_AGENT,
          workflow: PAYG_WORKFLOW_CODING_AGENT,
          requestId: `${binding.runId}:turn:${binding.generation}:${createRuntimeV2PaidCallId()}`,
          threadId: binding.threadId,
        });
        // Not every provider reader throws on an empty reply: the OpenAI-compatible one returns it. A run died
        // mid-task on exactly that (2026-12-30: thinking only, no text, no tool request), so it is asked again
        // on the same setting as a thrown empty reply.
        const { kind } = classifyModelTurn(response);
        const silent = kind === ModelTurnKind.EMPTY || kind === ModelTurnKind.REASONING_ONLY;
        if (!silent || attempt >= emptyRetries) return response;
        this.logger.warn(
          `Runtime V2 empty turn, retry ${String(attempt + 1)}/${String(emptyRetries)}`,
        );
      } catch (error: unknown) {
        const empty =
          error instanceof BusinessException && error.code === RUNTIME_V2_EMPTY_RESPONSE_CODE;
        if (empty) {
          if (attempt >= emptyRetries) throw error;
          continue;
        }
        // A provider answering 500, 502, 503, 504, 429 or 408 has said nothing
        // about the request — the identical call can succeed a second later.
        // Ending the run on it discarded every tool already executed: a
        // supervised run lost sixteen admitted tools and a pending edit to one
        // `OLLAMA returned error status=500`. A 4xx still ends the run at once,
        // because repeating a request the provider rejected is not a recovery.
        const transient =
          error instanceof BusinessException && error.code === RUNTIME_V2_TRANSIENT_PROVIDER_CODE;
        if (!transient || attempt >= transientRetries) throw error;
        this.logger.warn(
          `Runtime V2 provider unavailable, retry ${String(attempt + 1)}/${String(
            transientRetries,
          )}: ${error.message}`,
        );
        await delay(transientProviderBackoffMs(attempt + 1));
      }
    }
  }

  /**
   * A correction turn, repaired on the same terms as an ordinary one.
   *
   * This used to call the provider and parse the reply inline, outside the
   * repair path every other turn goes through. The asymmetry decided runs. A
   * correction instruction asks the model to stop narrating and emit a tool
   * request, which is exactly the moment a model is most likely to produce a
   * slightly malformed one — and here that threw instead of being repaired.
   * The throw was then swallowed by the caller, so the announcement it was
   * sent to correct became the run's completed answer. Observed on a
   * supervised run that ended at "Let me also check the existing test file
   * content." and was reported as success, with nothing logged anywhere.
   */
  private correctDrift(
    binding: RuntimeV2BoundInput,
    runtimeContext: Awaited<ReturnType<ContextAssemblyManager['assemble']>>,
    routingMode: string,
    instruction: string,
  ): Promise<RuntimeV2ModelTurn> {
    return this.callWithRepair(
      binding,
      {
        ...runtimeContext,
        systemPrompt: `${runtimeContext.systemPrompt}\n\n${instruction}`,
      },
      routingMode,
    );
  }

  /**
   * One model turn, corrected once if it drifted.
   *
   * A run that answers with an announcement — "I'll start by listing the
   * workspace" — did no work at all, so accepting it ends every multi-step task
   * after one step.
   */
  private async turnWithDriftCorrection(
    binding: RuntimeV2BoundInput,
    runtimeContext: Awaited<ReturnType<ContextAssemblyManager['assemble']>>,
    routingMode: string,
    turn: RuntimeV2ModelTurn,
    firstTurn = false,
  ): Promise<RuntimeV2ModelTurn> {
    if (turn.output.kind !== 'final' || binding.toolDefinitions.length === 0) {
      return turn;
    }
    // "I created the file. I can't run it without a database" reports work a tool really did; only a reply
    // that did nothing can deny what the catalog grants.
    const reported = !firstTurn && reportsFinishedWork(turn.output.content);
    if (!reported && isCapabilityDenial(turn.output.content)) {
      return this.correctCapabilityDrift(binding, runtimeContext, routingMode);
    }
    // A read-only (Plan) run is right to ask before it goes further: it cannot do the work itself.
    if (runtimeContext.runReadOnly !== true && asksToContinue(turn.output.content)) {
      // Fail closed: without a read-only next step the question itself is the answer, and no later correction
      // may push the model into the change it asked about.
      return (await this.tellToGoOn(binding, runtimeContext, routingMode)) ?? turn;
    }
    // A question only the user may answer ends the run: no correction below may push the model past it.
    if (waitsForTheUser(turn.output.content)) return turn;
    const announces = firstTurn ? isUnfulfilledIntent : isUnfulfilledIntentAfterTools;
    if (announces(turn.output.content)) {
      return this.nudgeIntoActing(
        binding,
        runtimeContext,
        routingMode,
        turn,
        announces,
        !firstTurn,
      );
    }
    // A completion claim on the first turn is a claim about work that cannot
    // have happened: no tool has run yet. A live round asked for a file and
    // the model replied `DONE`, the run recorded `run.completed`, and the
    // workspace was empty — the silent stop wearing the face of success.
    // Continuations are exempt because by then "done" is usually true.
    return firstTurn && isHollowCompletion(turn.output.content)
      ? this.nudgeIntoActing(binding, runtimeContext, routingMode, turn, isHollowCompletion)
      : turn;
  }

  /**
   * One extra turn for a reply that asked "shall I continue?". Best effort: the
   * question is still a readable answer, so a failed or repeated one is kept
   * and never fails the run. Null means "keep the first reply".
   */
  private async tellToGoOn(
    binding: RuntimeV2BoundInput,
    runtimeContext: Awaited<ReturnType<ContextAssemblyManager['assemble']>>,
    routingMode: string,
  ): Promise<RuntimeV2ModelTurn | null> {
    try {
      const next = await this.correctDrift(
        binding,
        runtimeContext,
        routingMode,
        RUNTIME_V2_CONTINUE_CORRECTION_INSTRUCTION,
      );
      return next.output.kind === 'tool' && isAutoContinueRead(next.output) ? next : null;
    } catch (error: unknown) {
      if (error instanceof RuntimeRunStoppedException || isRuntimeV2AccessRefusal(error)) {
        throw error;
      }
      this.logger.warn(
        `Runtime V2 run ${binding.runId}: could not ask the model to go on: ${error instanceof Error ? error.name : 'UnknownError'}`,
      );
      return null;
    }
  }

  /**
   * Asks the model to act, and refuses to call a second announcement an answer.
   *
   * The nudge itself is best effort: a provider that returns nothing to the
   * extra call must not cost the user the answer the first call already gave.
   * But a model that announces again after being told the loop exists has done
   * no work, and storing that as a completed answer is the silent stop.
   */
  private async nudgeIntoActing(
    binding: RuntimeV2BoundInput,
    runtimeContext: Awaited<ReturnType<ContextAssemblyManager['assemble']>>,
    routingMode: string,
    turn: RuntimeV2ModelTurn,
    stillUnfulfilled: (content: string) => boolean,
    toolsRan = false,
  ): Promise<RuntimeV2ModelTurn> {
    let announcement = turn.output.kind === 'final' ? turn.output.content : '';
    let lastFailure: string | undefined;
    for (let attempt = 0; attempt < RUNTIME_V2_INTENT_CORRECTION_ATTEMPTS; attempt += 1) {
      let corrected: RuntimeV2ModelTurn;
      try {
        corrected = await this.correctUnfulfilledIntent(binding, runtimeContext, routingMode);
      } catch (error: unknown) {
        // A quota, credit or plan refusal is the answer: retrying it would
        // change nothing and report it as "announced without acting". A Stop
        // ends the run, so no further correction is owed either.
        if (error instanceof RuntimeRunStoppedException || isRuntimeV2AccessRefusal(error)) {
          throw error;
        }
        // This was `catch { return latest }`: one failed correction abandoned
        // the two attempts still owed AND stored the announcement as a
        // completed answer, logging nothing. The reasoning was that a failed
        // extra call must not cost the user the answer the first call gave —
        // but the first call's answer is the announcement, which is precisely
        // what this method exists to reject. So the guard against the silent
        // stop was itself the silent stop, and the run was marked completed.
        // Retry the attempt instead, and say why it failed.
        lastFailure = error instanceof Error ? error.message : String(error);
        this.logger.warn(
          `Runtime V2 intent correction ${String(attempt + 1)}/${String(
            RUNTIME_V2_INTENT_CORRECTION_ATTEMPTS,
          )} failed: ${lastFailure}`,
        );
        continue;
      }
      // A corrected reply that asks the user to confirm is returned as it is, before it is judged as narration.
      if (
        corrected.output.kind !== 'final' ||
        waitsForTheUser(corrected.output.content) ||
        !stillUnfulfilled(corrected.output.content)
      ) {
        return corrected;
      }
      announcement = corrected.output.content;
    }
    // Asked repeatedly and narrated every time. Storing that as a completed
    // answer is the silent stop this exists to prevent. When the corrections
    // failed rather than narrated, the last reason travels with the message —
    // an operator reading "announced without acting" needs to know whether the
    // model refused to act or the correction call never landed.
    throw new BusinessException(
      `${toolsRan ? RUNTIME_V2_ANNOUNCED_AFTER_TOOLS_MESSAGE : RUNTIME_V2_ANNOUNCED_WITHOUT_ACTING_MESSAGE} ${excerpt(announcement)}${
        lastFailure === undefined ? '' : ` Last correction failure: ${lastFailure}`
      }`,
      RUNTIME_V2_ANNOUNCED_WITHOUT_ACTING_CODE,
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }

  private async modelInstruction(binding: RuntimeV2BoundInput): Promise<string> {
    return buildRuntimeV2ModelInstruction(
      binding.toolDefinitions,
      this.toolCatalogs.carriesToolsNatively(
        binding.provider,
        binding.model,
        await this.turnOptions(binding),
      ),
    );
  }

  private async turnOptions(binding: RuntimeV2BoundInput): Promise<ExecutionOptions> {
    return (
      (await this.toolLane?.executionOptions(
        binding.provider,
        binding.model,
        binding.toolDefinitions,
      )) ?? runtimeV2TurnExecutionOptions(binding.toolDefinitions)
    );
  }

  /**
   * The prompt that matches how this call carries its tools. The prompt is written before the call, so when the tools
   * do not go out natively after all (refused, or the catalog was unreachable in between) the short list in it is
   * replaced with the full one; otherwise the model would know the tools by name only.
   */
  private promptForLane<T extends { systemPrompt?: string | null }>(
    binding: RuntimeV2BoundInput,
    context: T,
    options: ExecutionOptions,
  ): T {
    const short = buildRuntimeV2ModelInstruction(binding.toolDefinitions, true);
    const prompt = context.systemPrompt;
    if (
      typeof prompt !== 'string' ||
      !prompt.includes(short) ||
      this.toolCatalogs.carriesToolsNatively(binding.provider, binding.model, options)
    ) {
      return context;
    }
    return {
      ...context,
      systemPrompt: prompt
        .split(short)
        .join(buildRuntimeV2ModelInstruction(binding.toolDefinitions)),
    };
  }

  /** Context for the run's first turn, before any tool has been called. */
  private async buildFirstTurnContext(
    binding: RuntimeV2BoundInput,
    payload: MessageRoutedData,
    thread: RuntimeThreadContext & { routingMode?: string | null },
    fileIds?: string[],
  ): Promise<Awaited<ReturnType<ContextAssemblyManager['assemble']>>> {
    const message = await this.messages.findById(binding.messageId);
    const carriers = readRunCarriers(message);
    // Through the shared gateway, like every other surface. The tool catalogue
    // is a PERSONA — appended to the user's system prompt, never substituted
    // for it, so the agent still knows what the user asked it to be.
    const { context, threadSettings } = await this.chatContextGateway.build({
      userId: binding.ownerId,
      threadId: binding.threadId,
      surface: ChatSurface.AGENT,
      historyLimit: this.agentHistoryMessages(),
      ...this.outsideReading?.linkRequest(
        runtimeLinkText(message?.metadata, carriers),
        payload.routingMode,
        thread.routingMode,
      ),
      provider: binding.provider,
      model: binding.model,
      maxOutputTokens: RUNTIME_V2_OUTPUT_RESERVE_TOKENS,
      personaInstruction: await this.modelInstruction(binding),
      crossThreadMaxTokens: readChatSetting(
        this.settings,
        chatSettingsRegistry.settings.agentOtherChatsMaxTokens,
      ),
      routingMode: payload.routingMode as RoutingMode,
      ...(fileIds === undefined ? {} : { fileIds }),
      ...workspaceContextPart(carriers),
    });
    const notes =
      carriers.outsideReading === true && message !== null
        ? await this.outsideReading?.readFiles(binding, context, {
            words: this.requestWords(message),
            routingMode: payload.routingMode,
            threadRoutingMode: thread.routingMode,
            threadSettings,
            onReply: (reply) => this.reportPaidCall(binding, reply, payload.routingMode),
          })
        : undefined;
    return withResearchNote(
      withRunReadOnly(withRuntimeFileNotes(context, notes), carriers),
      carriers,
    );
  }

  /** The first message of the run holds what the start promised: read-only and the workspace context. */
  private async runCarriers(binding: RuntimeV2BoundInput): Promise<RuntimeV2RunCarriers> {
    return readRunCarriers(await this.messages.findById(binding.messageId));
  }

  /**
   * Calls the provider, and on a malformed tool request asks again with the
   * repair instruction appended. Exhausting the attempts is a real fault.
   *
   * How many attempts depends on what went wrong. A dialect or schema error is
   * corrected on the next turn or not at all, so it keeps its single retry. A
   * request cut off by the output limit is a different problem: the shape was
   * right and only the size was wrong, so each attempt can cut the body
   * further and the demanded size shrinks with it.
   */
  private async callWithRepair(
    binding: RuntimeV2BoundInput,
    runtimeContext: Awaited<ReturnType<ContextAssemblyManager['assemble']>>,
    routingMode: string,
  ): Promise<{
    response: Awaited<ReturnType<ChatExecutionManager['callProvider']>>;
    output: ReturnType<typeof parseRuntimeV2ModelOutput>;
  }> {
    let turn = await settleNativeTurn(
      this.callRuntimeProvider(binding, runtimeContext, routingMode),
    );
    let lastContent = '';
    let rejection: unknown;
    let repairs = 0;
    for (;;) {
      // Outside the `try`: an empty reply is not a malformed request to repair.
      if (turn.response !== undefined) assertRuntimeV2TurnAnswered(turn.response);
      try {
        // A native call the provider layer could not map back is the same kind
        // of mistake as a malformed text request, so it gets the repair turn
        // instead of ending the run.
        if (turn.response === undefined) throw turn.error;
        const response = turn.response;
        lastContent = response.content;
        assertRuntimeV2CallNotCut(response);
        // A native call is the provider's own structured answer; only without
        // one is the text searched for a request the model wrote by hand.
        const output =
          runtimeV2OutputFromNativeCalls(response.toolCalls, binding.toolDefinitions) ??
          parseRuntimeV2ModelOutput(response.content, binding.toolDefinitions);
        // The single choke point of a read-only run: every tool request of every
        // turn, repair and correction passes here before it can become an invocation.
        if (output.kind === 'tool') {
          refuseNonReadInvocation(
            { readOnly: runtimeContext.runReadOnly === true },
            findRequestedDefinition(binding.toolDefinitions, output.toolName, output.toolVersion),
            output.toolName,
          );
        }
        return { response, output };
      } catch (error: unknown) {
        rejection = error;
        if (repairs >= repairAttemptsFor(error)) {
          break;
        }
        repairs += 1;
        this.logger.warn(
          `Runtime V2 repair ${String(repairs)}/${String(repairAttemptsFor(error))}: ${repairDiagnosis(error)}`,
        );
        turn = await settleNativeTurn(
          this.repairTurn(binding, runtimeContext, routingMode, error, repairs),
        );
      }
    }
    // The repair turns were the chances and none was taken. That is a run that
    // cannot continue, but it is still a model failing to follow a protocol —
    // not a fault in this service. Raising the raw parse error here reached the
    // exception filter and the user was shown "Internal server error" with
    // nothing to act on.
    //
    // A model that kept asking for a write on a read-only run is told so by its own code.
    if (rejection instanceof RuntimeV2ReadOnlyRefusal) throw readOnlyRefusedFailure(rejection);
    // The diagnosis comes before the quote. The whole message is bounded and
    // the quoted request is the long part, so putting the reason last would
    // make it the first thing lost — and it is the part worth reading.
    throw new BusinessException(
      [RUNTIME_V2_UNREPAIRABLE_REQUEST_MESSAGE, repairDiagnosis(rejection), excerpt(lastContent)]
        .filter((value) => value.length > 0)
        .join(' '),
      RUNTIME_V2_UNREPAIRABLE_REQUEST_CODE,
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }

  /**
   * One corrective call, told what was actually wrong with the last request.
   *
   * The parser's message names the offending key, the failing rule, or the fact
   * that the object never closed. It used to be discarded, so the repair turn
   * could only say "invalid" — and a model that believes its request is correct
   * repeats it. Quoting the real reason is what turns the retry into a
   * correction.
   */
  private async repairTurn(
    binding: RuntimeV2BoundInput,
    runtimeContext: Awaited<ReturnType<ContextAssemblyManager['assemble']>>,
    routingMode: string,
    rejection: unknown,
    attempt: number,
  ): Promise<Awaited<ReturnType<ChatExecutionManager['callProvider']>>> {
    return this.paidCall(
      binding,
      {
        ...runtimeContext,
        systemPrompt: [
          runtimeContext.systemPrompt,
          binding.toolDefinitions.length === 0
            ? RUNTIME_V2_NO_TOOLS_REPAIR_INSTRUCTION
            : repairGuidance(rejection, attempt),
          repairDiagnosis(rejection),
        ]
          .filter((value): value is string => value !== null && value.length > 0)
          .join('\n\n'),
      },
      routingMode,
      {
        surface: PaygSurface.CODING_AGENT,
        workflow: PAYG_WORKFLOW_CODING_AGENT_REPAIR,
        requestId: `${binding.runId}:repair:${binding.generation}:${createRuntimeV2PaidCallId()}`,
        threadId: binding.threadId,
      },
    );
  }

  /**
   * One paid model call of the run, the only way this loop reaches a provider.
   * It holds the run's Stop key while in flight, and whatever was billed is
   * reported, a stopped call included.
   *
   * A vendor that refuses our function tools for this model gets the same turn
   * once more with the tools written in the prompt. That is a call of its own,
   * under its own hold; the refused one was already released. Its own failure
   * is thrown as it is, so this can never loop.
   */
  private async paidCall(
    binding: RuntimeV2BoundInput,
    runtimeContext: Parameters<ChatExecutionManager['callProvider']>[2],
    routingMode: string,
    paygCall: PaygCallOptions,
  ): Promise<Awaited<ReturnType<ChatExecutionManager['callProvider']>>> {
    const options = await this.turnOptions(binding);
    try {
      return await this.paidCallWith(binding, runtimeContext, routingMode, paygCall, options);
    } catch (error: unknown) {
      if (
        !(error instanceof ProviderFunctionToolsRejectedException) ||
        !this.toolCatalogs.carriesToolsNatively(binding.provider, binding.model, options)
      ) {
        throw error;
      }
      this.logger.warn(
        `Runtime V2 run ${binding.runId}: ${binding.provider}/${binding.model} refused function tools - asking once more with the tools in the prompt`,
      );
      this.toolLane?.recordRefusal(binding.provider, binding.model);
      return this.paidCallWith(
        binding,
        runtimeContext,
        routingMode,
        {
          ...paygCall,
          requestId: `${paygCall.requestId ?? binding.runId}:text-tools:${createRuntimeV2PaidCallId()}`,
        },
        { ...options, nativeToolsOff: true },
      );
    }
  }

  private async paidCallWith(
    binding: RuntimeV2BoundInput,
    runtimeContext: Parameters<ChatExecutionManager['callProvider']>[2],
    routingMode: string,
    paygCall: PaygCallOptions,
    options: ExecutionOptions,
  ): Promise<Awaited<ReturnType<ChatExecutionManager['callProvider']>>> {
    const laned = this.promptForLane(binding, runtimeContext, options);
    const context = (await this.inputLimit?.fit(binding, laned, options)) ?? laned;
    const preview = this.previewFor(binding, options);
    const shown = preview === undefined ? context : { ...context, answerPreview: preview.sink };
    const call = (
      signal: AbortSignal | undefined,
    ): Promise<Awaited<ReturnType<ChatExecutionManager['callProvider']>>> =>
      this.execution.callProvider(
        binding.provider,
        binding.model,
        withCallDeadline(shown, signal),
        Date.now(),
        false,
        undefined,
        routingMode,
        options,
        TokenLedgerContext.CHAT,
        paygCall,
      );
    try {
      const response = await (
        this.runStop === undefined ? call(undefined) : this.runStop.guard(binding, call)
      ).finally(() => preview?.close());
      await this.reportPaidCall(binding, response, routingMode);
      return response;
    } catch (error: unknown) {
      // No cost event: `run.cancelled` closed the journal. Audit still counts it.
      if (error instanceof RuntimeRunStoppedException && error.billed !== undefined) {
        void this.publishUsage(binding, error.billed, routingMode);
      }
      throw error;
    }
  }

  /** Tells audit, the client's run totals and the step record about one paid call of the run. */
  private async reportPaidCall(
    binding: RuntimeV2BoundInput,
    response: Awaited<ReturnType<ChatExecutionManager['callProvider']>>,
    routingMode: string,
  ): Promise<void> {
    void this.publishUsage(binding, response, routingMode);
    await this.reportUsage(binding, response);
    await this.recordStep(binding, response);
  }

  /**
   * A live preview of this call, or none. Only when the tools travel natively (or there are none): a tool request
   * written as text carries its arguments, which can be a file's content.
   */
  private previewFor(
    binding: RuntimeV2BoundInput,
    options: ExecutionOptions,
  ): RuntimeV2Preview | undefined {
    this.previews ??= new RuntimeV2PreviewManager(this.store, this.settings);
    // The switch is read first: with the preview off nothing else is asked about the call.
    const preview = this.previews.open(binding);
    const written =
      preview !== undefined &&
      binding.toolDefinitions.length > 0 &&
      !this.toolCatalogs.carriesToolsNatively(binding.provider, binding.model, options);
    return written ? undefined : preview;
  }

  /**
   * Tells audit usage and tracing about one paid model call, with no text (see
   * `buildAgentUsageEvent`). The money has already moved and the answer exists,
   * so a broker failure is logged and never fails the turn.
   */
  private async publishUsage(
    binding: RuntimeV2BoundInput,
    response: Awaited<ReturnType<ChatExecutionManager['callProvider']>>,
    routingMode: string,
  ): Promise<void> {
    if (this.rabbit === undefined) return;
    try {
      await this.rabbit.publish(
        EventPattern.MESSAGE_COMPLETED,
        buildAgentUsageEvent(binding, response, routingMode),
      );
    } catch (error: unknown) {
      this.logger.warn(
        `Runtime V2 usage event not published for run ${binding.runId}: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
    }
  }

  /**
   * Tells the client what one paid model call used, and for a PAYG user what it
   * cost (F108). The panel counts a run's tokens live from these events.
   *
   * `settledCostMicroUsd` is on the response only when auth-service named the
   * user PAYG, so nobody else is ever told a cost. It runs after the money has
   * moved and the answer exists, so it can never fail the turn: a store hiccup is
   * logged (the run id only, never an amount) and the turn carries on. Every paid
   * call of a run goes through here - the turn AND each repair turn - so the
   * client's total is the run's whole bill rather than its first call.
   */
  private async reportUsage(
    binding: RuntimeV2BoundInput,
    response: Awaited<ReturnType<ChatExecutionManager['callProvider']>>,
  ): Promise<void> {
    const { inputTokens, outputTokens, cachedPromptTokens: cachedInputTokens } = response;
    const costMicros = response.settledCostMicroUsd;
    const nothingToTell = [costMicros, inputTokens, outputTokens].every(
      (value) => value === undefined,
    );
    if (nothingToTell || binding.claimId === undefined) return;
    try {
      await this.store.appendUsage({
        ...binding,
        claimId: binding.claimId,
        idempotencyKey: createRuntimeV2Identity('usage'),
        ...(costMicros === undefined ? {} : { costMicros }),
        ...(inputTokens === undefined ? {} : { inputTokens }),
        ...(outputTokens === undefined ? {} : { outputTokens }),
        ...(cachedInputTokens === undefined ? {} : { cachedInputTokens }),
      });
    } catch (error: unknown) {
      this.logger.warn(
        `Runtime V2 usage event not published for run ${binding.runId}: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
    }
  }

  /**
   * Writes what one paid call used into the run's step record, for the totals on
   * the final answer. Like the cost report it runs after the money has moved, so
   * a failure is logged and never fails the turn; the answer then simply carries
   * the totals it could add up.
   */
  private async recordStep(
    binding: RuntimeV2BoundInput,
    response: Awaited<ReturnType<ChatExecutionManager['callProvider']>>,
  ): Promise<void> {
    const scope = currentStepScope();
    if (this.stepUsage === undefined || scope === undefined) return;
    try {
      await this.stepUsage.record(binding, nextStepField(scope), response);
    } catch (error: unknown) {
      this.logger.warn(
        `Runtime V2 step not recorded for run ${binding.runId}: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
    }
  }

  /**
   * The metadata of the run's final answer: which run it closes and, when the run
   * took more than one model call, what all of them used. The answer's own
   * `inputTokens` stays the last call's (it is the size of the model's window and
   * other code reads it as that); the totals sit beside it.
   */
  private async answerMetadata(binding: RuntimeV2BoundInput): Promise<{
    runtimeV2: ReturnType<typeof runTotalsMetadata> & { runId: string; generation: string };
  }> {
    let totals = null;
    try {
      totals = (await this.stepUsage?.totals(binding)) ?? null;
    } catch (error: unknown) {
      this.logger.warn(
        `Runtime V2 totals not read for run ${binding.runId}: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
    }
    return {
      runtimeV2: {
        runId: binding.runId,
        generation: binding.generation,
        ...runTotalsMetadata(totals),
      },
    };
  }

  /**
   * Publishes the answer to the journal, stores it, then ends the run.
   *
   * The journal write comes BEFORE terminalizing so a client reading by cursor
   * receives the text ahead of `run.completed` and never has to reconcile a
   * finished run that never said anything. Persisting the message alone left
   * the answer visible only to whoever queried the database. It also comes
   * BEFORE the stored reply: the journal refuses a run Stop already ended, so
   * an answer that arrives after Stop is billed but never saved.
   */
  private async finishFirstTurn(
    binding: RuntimeV2BoundInput,
    content: string,
    response: Awaited<ReturnType<ChatExecutionManager['callProvider']>>,
    claimId: string,
    extra: Record<string, unknown> = {},
  ): Promise<void> {
    await this.store.appendModelOutput({
      ...binding,
      claimId,
      idempotencyKey: createRuntimeV2Identity('model-output'),
      turnId: createRuntimeV2Identity('turn'),
      text: content,
    });
    await this.messages.create({
      threadId: binding.threadId,
      role: MessageRole.ASSISTANT,
      content,
      provider: response.provider,
      model: response.model,
      ...(response.inputTokens === undefined ? {} : { inputTokens: response.inputTokens }),
      ...(response.outputTokens === undefined ? {} : { outputTokens: response.outputTokens }),
      latencyMs: response.latencyMs,
      usedFallback: false,
      metadata: { ...extra, ...(await this.answerMetadata(binding)) } as JsonObject,
    });
    await this.store.terminalize({
      ...binding,
      claimId,
      idempotencyKey: createRuntimeV2Identity('terminal'),
      status: 'completed',
      completedAt: new Date().toISOString(),
    });
  }

  private async endInterrupted(binding: RuntimeV2BoundInput, claimId: string): Promise<void> {
    try {
      await this.store.terminalize({
        ...binding,
        claimId,
        idempotencyKey: createRuntimeV2Identity('terminal'),
        status: 'failed',
        completedAt: new Date().toISOString(),
        reason: runtimeV2TerminalReason(
          new BusinessException(
            RUN_INTERRUPTED_MESSAGE,
            TURN_INTERRUPTED_CODE,
            HttpStatus.CONFLICT,
          ),
        ),
      });
    } catch (error: unknown) {
      this.logger.warn(
        `endInterrupted: run ${binding.runId} was not ended: ${error instanceof Error ? error.name : 'UnknownError'}`,
      );
    }
  }

  private async releaseOnShutdown(
    binding: RuntimeV2BoundInput,
    claimId: string,
    live?: LiveTurn,
  ): Promise<void> {
    if (live === undefined) return;
    live.releaseRun = () => this.endInterrupted(binding, claimId);
    // The stop came while the claim was being made: its release found nothing to end yet.
    if (live.abandoned) {
      await live.releaseRun();
      throw new TurnAbandonedError();
    }
  }

  /**
   * Everything before the first model call: the run's research and context, and for a chat question the file step
   * and the chat tools. Null when the turn is already answered (a file reply, or a new file written).
   *
   * The claim rides on the binding the model calls use so each paid call can publish its cost (F108). Everything
   * else keeps the unclaimed binding, so no other store call changes shape.
   */
  private async prepareFirstTurn(
    binding: RuntimeV2BoundInput,
    payload: MessageRoutedData,
    thread: RuntimeThreadContext & { routingMode?: string | null },
    claimId: string,
  ): Promise<RuntimeV2FirstTurn | null> {
    const chat = (await this.chatTurn?.open(binding)) ?? null;
    if (chat !== null) await this.chatTurn?.keepResearchPrivate(binding, chat);
    // Before the context, which reads the evidence off the run's first message.
    await this.research?.run(binding, payload, thread.routingMode);
    const files =
      chat === null
        ? undefined
        : await this.chatTurn?.files(binding, payload, thread.routingMode, chat);
    if (files?.step.kind === 'reply') {
      const { response, metadata } = files.step;
      await this.finishFirstTurn(binding, response.content, response, claimId, metadata);
      return null;
    }
    const runtimeContext = await this.buildFirstTurnContext(
      binding,
      payload,
      thread,
      files?.step.fileIds,
    );
    const claimed: RuntimeV2BoundInput = { ...binding, claimId };
    if (chat === null) {
      const briefed = await this.withRequestNotes(binding, payload, thread, runtimeContext);
      return { runtimeContext: briefed, claimed, isChat: false };
    }
    if (files === undefined || this.chatTurn === undefined) {
      return { runtimeContext, claimed, isChat: false };
    }
    if (files.step.work !== undefined) {
      const written = await this.chatTurn.write(
        claimed,
        payload,
        thread.routingMode,
        runtimeContext,
        files.step,
        files.turnIntent,
      );
      const metadata = await this.chatTurn.metadataOf(binding.threadId, written, runtimeContext);
      await this.finishFirstTurn(binding, written.content, written, claimId, metadata);
      return null;
    }
    const tools = await this.chatTurn.tools(
      claimed,
      payload,
      thread.routingMode,
      chat,
      runtimeContext,
      await this.modelInstruction(binding),
      files.turnIntent,
    );
    return {
      runtimeContext: tools.context,
      claimed: { ...claimed, toolDefinitions: tools.toolDefinitions },
      isChat: true,
    };
  }

  /**
   * The request helper's notes for a coding-agent run's first turn, added after the cached prefix. Asked under the
   * turn's privacy scope, so a local-only run never sends the request to a cloud model. Any failure leaves the
   * context as it was.
   */
  private async withRequestNotes(
    binding: RuntimeV2BoundInput,
    payload: MessageRoutedData,
    thread: { routingMode?: string | null },
    context: Awaited<ReturnType<ContextAssemblyManager['assemble']>>,
  ): Promise<Awaited<ReturnType<ContextAssemblyManager['assemble']>>> {
    const helper = this.requestHelper;
    if (helper === undefined) return context;
    try {
      const message = await this.messages.findById(binding.messageId);
      if (message === null) return context;
      const words = this.requestWords(message);
      if (isTrivialUserText(words)) return context;
      const notes = await runInLocalOnlyScope(
        localOnlyTurnOf(payload.routingMode, thread.routingMode, []),
        () => helper.brief(words),
      );
      if (notes === null) return context;
      return {
        ...context,
        systemPromptTail: [context.systemPromptTail, notes].filter(Boolean).join('\n\n'),
      };
    } catch {
      this.logger.warn('withRequestNotes: skipped, the run continues without them');
      return context;
    }
  }

  /**
   * What the user typed (`clientIntent`). A client that sends none leaves only the composed prompt, whose request
   * sits at its end, so the end is what is kept. Passwords are redacted before the cut, so a cut cannot split one.
   */
  private requestWords(message: { content: string; metadata?: unknown }): string {
    const typed = (message.metadata as { clientIntent?: unknown } | null | undefined)?.clientIntent;
    return typeof typed === 'string' && typed.trim() !== ''
      ? redactArchivePasswords(typed)
      : redactArchivePasswords(message.content).slice(
          -readChatSetting(
            this.settings,
            chatSettingsRegistry.settings.agentRequestHelperMaxInputChars,
          ),
        );
  }

  private async executeClaimedRun(
    binding: RuntimeV2BoundInput,
    payload: MessageRoutedData,
    live?: LiveTurn,
  ): Promise<void> {
    const thread = await this.threads.findById(binding.threadId);
    if (thread?.userId !== binding.ownerId) {
      throw new EntityNotFoundException('ChatThread', binding.threadId);
    }
    const deliveryId = createRuntimeV2Identity('delivery');
    if (live?.abandoned === true) throw new TurnAbandonedError();
    const claim = await this.store.claimRouted({
      ...binding,
      deliveryId,
      messageId: payload.messageId,
      provider: payload.selectedProvider,
      model: payload.selectedModel,
    });
    if (!claim.claimed) return;
    await this.releaseOnShutdown(binding, claim.claimId, live);

    await this.store.markProviderDispatched({
      ...binding,
      claimId: claim.claimId,
      idempotencyKey: createRuntimeV2Identity('dispatch'),
      dispatchedAt: new Date().toISOString(),
    });

    try {
      assertNotPrivacyRefused(payload.routingRefusalCode);
      // A model ROUTING chose is checked against the plan before it is called;
      // a model the user named was checked when the run was admitted.
      if (payload.routingMode !== RoutingMode.MANUAL_MODEL) {
        // Never a model only bought credit opens: that one is the user's own pick (ADR-350).
        await this.access.assertRoutedAgentModel(
          binding.ownerId,
          binding.provider,
          binding.model,
          {},
        );
      }
      const prepared = await this.prepareFirstTurn(binding, payload, thread, claim.claimId);
      if (prepared === null) return;
      const { runtimeContext, claimed, isChat } = prepared;
      const { response, output } = await this.turnWithDriftCorrection(
        claimed,
        runtimeContext,
        payload.routingMode,
        await this.callWithRepair(claimed, runtimeContext, payload.routingMode),
        true,
      );
      if (output.kind === 'tool') {
        await this.publishNarration(binding, claim.claimId, response.content);
        const invocation = this.newToolInvocation(binding, output, createRuntimeV2Identity('turn'));
        await this.recordToolRequest(binding, invocation);
        await this.store.admitInvocation({
          ...binding,
          invocation,
        });
        return;
      }
      const answer = await this.completeAnswer(
        claimed,
        runtimeContext,
        payload.routingMode,
        response,
        output.content,
        isChat,
      );
      const { content, metadata } = answer;
      await this.finishFirstTurn(binding, content, answer.response, claim.claimId, metadata);
    } catch (error: unknown) {
      if (await this.endedByStop(binding, error)) return;
      await this.store.terminalize({
        ...binding,
        claimId: claim.claimId,
        idempotencyKey: createRuntimeV2Identity('terminal'),
        // Paused rather than failed when the wallet is what ran out (E6).
        status: runtimeV2TerminalStatus(error),
        completedAt: new Date().toISOString(),
        // Without this the client received `run.failed` with an empty payload:
        // it could show that the run died but never why, which made every live
        // failure a log-diving exercise.
        reason: runtimeV2TerminalReason(error),
      });
      throw error;
    }
  }
}
