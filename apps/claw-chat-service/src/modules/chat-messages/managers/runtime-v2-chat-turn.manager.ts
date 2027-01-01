import { Injectable, Logger, Optional } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';
import type { TurnIntentPayload } from '@claw/shared-types';
import { modelCanCallMediaTools } from '@claw/shared-utilities';

import { FILE_GENERATION_PROVIDER, THREAD_HISTORY_FETCH_LIMIT } from '../../../common/constants';
import { ChatSurface } from '../../../common/enums/chat-surface.enum';
import { ResearchMode } from '../../../common/enums/research-mode.enum';
import type { ChatMessage } from '../../../generated/prisma';
import { FileTurnOutcomeKind } from '../../file-turn/enums/file-turn-outcome-kind.enum';
import { FileTurnManager } from '../../file-turn/managers/file-turn.manager';
import type { FileTurnOutcome, FileTurnRequest } from '../../file-turn/types/file-turn.types';
import { openFileJob, runFileJob } from '../../file-turn/utilities/file-job.utility';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import { ChatMessagesRepository } from '../repositories/chat-messages.repository';
import { StreamCancellationService } from '../services/stream-cancellation.service';
import { RuntimeV2Store } from '../repositories/runtime-v2.store';
import { RuntimeV2RunStopService } from '../services/runtime-v2-run-stop.service';
import { ZeroRetentionService } from '../services/zero-retention.service';
import { ZeroRetentionPreviewService } from '../services/zero-retention-preview.service';
import type { AppApprovalNotice } from '../types/app-approval.types';
import type { AssembledContext } from '../types/context.types';
import type { LlmResponse, MessageRoutedData } from '../types/execution.types';
import type {
  RuntimeV2ChatFileStep,
  RuntimeV2ChatTools,
} from '../types/runtime-v2-chat-turn.types';
import type { RuntimeV2BoundInput } from '../types/runtime-v2-store.types';
import { buildGenerationMetaPart } from '../utilities/answer-outcome-metadata.utility';
import { withArchiveFileIds } from '../utilities/archive-history.utility';
import { localOnlyTurnOf, runInLocalOnlyScope } from '../utilities/local-only-turn.utility';
import { buildVendorToolsMetaPart } from '../utilities/assistant-metadata.utility';
import { labToolMetaPart } from '../utilities/media-metadata.utility';
import { turnAsksForMedia } from '../utilities/media-tool-eligibility.utility';
import { lastTurnUsedPlatform } from '../utilities/platform-first.utility';
import { latestTurnTexts } from '../utilities/platform-need.utility';
import { buildPluginMetaPart } from '../utilities/plugin-metadata.utility';
import { needsPluginLoop, runIdOf } from '../utilities/plugin-refs.utility';
import { markTainted, outsideTextMetaPart } from '../utilities/plugin-taint.utility';
import { namesPrivateWork } from '../utilities/private-work.utility';
import { readOrElse } from '../utilities/read-or-else.utility';
import { toolRowsHoldOutsideText } from '../utilities/runtime-v2-outside-rows.utility';
import { readRunCarriers } from '../utilities/runtime-v2-run-carriers.utility';
import { ChatExecutionManager } from './chat-execution.manager';
import { PlatformNeedManager } from './platform-need.manager';
import { SurfaceFileTurnManager } from './surface-file-turn.manager';
import type { JsonObject } from '../../../common/types/database-json.types';

/**
 * A plain question sent to the agent engine (a read-only run marked `chatTurn`) gets what chat gives a turn:
 * the file step, the connected apps and the media tools. It owns none of them (rule 59): every step is the manager
 * chat itself uses. A change in a connected app pauses on the permission card only for a client that said it shows
 * one (`approvalCards`); the question travels in the run journal. Any other client is refused unless the user already
 * allowed the change, and the answer says so.
 */
@Injectable()
export class RuntimeV2ChatTurnManager {
  private readonly logger = new Logger(RuntimeV2ChatTurnManager.name);

  constructor(
    private readonly messages: ChatMessagesRepository,
    private readonly fileTurn: FileTurnManager,
    private readonly surfaceFiles: SurfaceFileTurnManager,
    private readonly platformNeed: PlatformNeedManager,
    private readonly execution: ChatExecutionManager,
    private readonly cancellation: StreamCancellationService,
    @Optional() private readonly runStop?: RuntimeV2RunStopService,
    @Optional() private readonly zeroRetention?: ZeroRetentionService,
    @Optional() private readonly settings?: CachedSettingsReader,
    @Optional() private readonly store?: RuntimeV2Store,
    @Optional() private readonly previews?: ZeroRetentionPreviewService,
  ) {}

  /** The run's own first message when it is a chat question; null for every other run. */
  async open(binding: RuntimeV2BoundInput): Promise<ChatMessage | null> {
    const message = await this.messages.findById(binding.messageId);
    return message !== null && readRunCarriers(message).chatTurn === true ? message : null;
  }

  /**
   * AUTO alone, as in chat: a question about a connected app, or about the user's own work in it, is never sent to
   * web search on its own. Stored as not needed, which the research step reads as already done.
   */
  async keepResearchPrivate(binding: RuntimeV2BoundInput, message: ChatMessage): Promise<void> {
    const metadata = message.metadata as Record<string, unknown>;
    if (metadata['researchMode'] !== ResearchMode.AUTO) return;
    const connected = await this.platformNeed.connected(binding.ownerId, binding.threadId);
    if (connected.length === 0) return;
    const words = this.wordsOf(message);
    if (
      !namesPrivateWork(words, connected) &&
      !lastTurnUsedPlatform(await this.window(binding, message), connected)
    ) {
      return;
    }
    await this.messages.updateMetadata(binding.messageId, {
      ...metadata,
      runtimeV2Research: 'not-needed',
    } as JsonObject);
  }

  /** The file step of chat. A file request is answered here or handed to the file lane (`work`). */
  async files(
    binding: RuntimeV2BoundInput,
    payload: MessageRoutedData,
    threadRoutingMode: string | null | undefined,
    message: ChatMessage,
  ): Promise<{ step: RuntimeV2ChatFileStep; turnIntent?: TurnIntentPayload | undefined }> {
    const window = await this.window(binding, message);
    return this.scoped(payload, threadRoutingMode, async () => {
      const turnIntent = payload.turnIntent ?? (await this.intentOf(binding, message, window));
      const outcome = await this.handleFiles(binding, {
        userId: binding.ownerId,
        threadId: binding.threadId,
        messages: turnIntent?.kind === 'FILE' ? this.withEditorContext(window, message) : window,
        turnIntent,
        isGenerationTurn: false,
        isMediaTurn: false,
      });
      return { step: this.stepOf(message, outcome), turnIntent };
    });
  }

  /** A new file is written by the file lane of chat, with the run's own model when the user picked one. */
  async write(
    binding: RuntimeV2BoundInput,
    payload: MessageRoutedData,
    threadRoutingMode: string | null | undefined,
    context: AssembledContext,
    step: Extract<RuntimeV2ChatFileStep, { kind: 'continue' }>,
    turnIntent: TurnIntentPayload | undefined,
  ): Promise<LlmResponse> {
    const manual = payload.routingMode === 'MANUAL_MODEL';
    return this.scoped(payload, threadRoutingMode, () =>
      this.execution.execute(
        {
          ...payload,
          selectedProvider: FILE_GENERATION_PROVIDER,
          selectedModel: 'auto',
          ...(turnIntent === undefined ? {} : { turnIntent }),
          ...(manual ? { fileWriter: { provider: binding.provider, model: binding.model } } : {}),
        },
        step.work === undefined ? context : { ...context, fileWork: step.work },
      ),
    );
  }

  /**
   * Connected apps first, then media. A turn that needs either runs without the workspace tools: its context takes
   * the app (or media) tools of chat instead, and the run protocol is taken out of the prompt.
   */
  async tools(
    binding: RuntimeV2BoundInput,
    payload: MessageRoutedData,
    threadRoutingMode: string | null | undefined,
    message: ChatMessage,
    context: AssembledContext,
    protocolInstruction: string,
    turnIntent: TurnIntentPayload | undefined,
  ): Promise<RuntimeV2ChatTools> {
    const plain = { context, toolDefinitions: binding.toolDefinitions };
    const own: Pick<RuntimeV2ChatTools, 'toolDefinitions'> = { toolDefinitions: [] };
    const words = this.wordsOf(message);
    try {
      const decided = await this.scoped(payload, threadRoutingMode, () =>
        this.withPlatforms(binding, message, context, words),
      );
      if (needsPluginLoop(decided)) {
        // The editor's open files, and whatever the client put around the question (project rules, attached text),
        // are text the user did not write: every change asks again.
        if (readRunCarriers(message).workspaceContext !== undefined || message.content !== words) {
          markTainted(decided);
        }
        const asking = this.askingOnCards(binding, message, decided);
        return { ...own, context: this.without(asking, protocolInstruction) };
      }
      if (
        turnAsksForMedia({ turnIntent }, words) &&
        modelCanCallMediaTools(binding.provider, binding.model)
      ) {
        const media: AssembledContext = {
          ...context,
          platformSurface: ChatSurface.CHAT,
          ...(turnIntent === undefined ? {} : { turnIntent }),
        };
        return { ...own, context: this.without(media, protocolInstruction) };
      }
    } catch (error: unknown) {
      this.logger.warn(
        `run ${binding.runId}: chat tools skipped - ${error instanceof Error ? error.message : 'error'}`,
      );
    }
    return plain;
  }

  /**
   * The approval card of chat, shown by the run's own client. Set after the platforms were chosen, so a
   * "connect first" card, which this client cannot show, is never raised.
   */
  private askingOnCards(
    binding: RuntimeV2BoundInput,
    message: ChatMessage,
    context: AssembledContext,
  ): AssembledContext {
    const store = this.store;
    const claimId = binding.claimId;
    if (readRunCarriers(message).approvalCards !== true) return context;
    if (store === undefined || claimId === undefined) return context;
    return {
      ...context,
      platformCards: true,
      approvalListener: async (notice) => {
        await store.appendAppApproval(
          { ...binding, claimId },
          await this.journaledNotice(binding.runId, notice),
        );
      },
    };
  }

  /** What of the question may be journaled: a private run's arguments stay in a short lease instead. */
  private async journaledNotice(
    runId: string,
    notice: AppApprovalNotice,
  ): Promise<AppApprovalNotice> {
    if ((await this.zeroRetention?.isRuntimeRunMarked(runId)) !== true) return notice;
    const { requestId } = notice.payload;
    if (notice.type === 'app.approval.resolved') {
      await this.previews?.release(requestId);
      return notice;
    }
    await this.previews?.hold(requestId, notice.payload.argsPreview);
    return { ...notice, payload: { ...notice.payload, argsPreview: '', previewHeld: true } };
  }

  /** What chat stores beside an answer: what ran in a connected app, media, a file, and the taint marker. */
  async metadataOf(
    threadId: string,
    response: LlmResponse,
    context: AssembledContext,
  ): Promise<Record<string, unknown>> {
    // A record that cannot be read cannot be told apart from outside text, and the answer is never lost to it.
    const toolRowsOutside = await readOrElse(
      async () => toolRowsHoldOutsideText(await this.messages.findToolRowsByThreadId(threadId)),
      true,
      (reason) => this.logger.warn(`metadataOf: agent records not read - ${reason}`),
    );
    return {
      ...buildVendorToolsMetaPart(response),
      ...labToolMetaPart(response, context),
      ...buildPluginMetaPart(response),
      ...buildGenerationMetaPart(response),
      ...outsideTextMetaPart(context, response, toolRowsOutside),
    };
  }

  private async withPlatforms(
    binding: RuntimeV2BoundInput,
    message: ChatMessage,
    context: AssembledContext,
    words: string,
  ): Promise<AssembledContext> {
    const turn = latestTurnTexts(await this.window(binding, message));
    return this.platformNeed.prepare({
      context: { ...context, platformSurface: ChatSurface.CHAT },
      userId: binding.ownerId,
      threadId: binding.threadId,
      messageId: binding.messageId,
      surface: ChatSurface.CHAT,
      text: words,
      previousText: turn.previousText,
      previousPlatforms: turn.previousPlatforms,
      runId: runIdOf(binding.messageId, binding.runId),
      zeroRetention: (await this.zeroRetention?.isRuntimeRunMarked(binding.runId)) === true,
    });
  }

  private without(context: AssembledContext, instruction: string): AssembledContext {
    const prompt = context.systemPrompt;
    return typeof prompt === 'string'
      ? { ...context, systemPrompt: prompt.split(instruction).join('').trim() }
      : context;
  }

  /** The words the person typed, without what the client composed around them. */
  private wordsOf(message: ChatMessage): string {
    const intent = (message.metadata as Record<string, unknown> | null)?.['clientIntent'];
    return typeof intent === 'string' && intent.length > 0 ? intent : message.content;
  }

  /** The thread up to the run's own message, oldest first. */
  private async window(binding: RuntimeV2BoundInput, message: ChatMessage): Promise<ChatMessage[]> {
    const recent = await this.messages.findRecentByThreadId(
      binding.threadId,
      THREAD_HISTORY_FETCH_LIMIT,
    );
    const ordered = [...recent].reverse();
    const index = ordered.findIndex((row) => row.id === message.id);
    return index < 0 ? [...ordered, message] : ordered.slice(0, index + 1);
  }

  private async intentOf(
    binding: RuntimeV2BoundInput,
    message: ChatMessage,
    window: readonly ChatMessage[],
  ): Promise<TurnIntentPayload | undefined> {
    return this.surfaceFiles.readIntent(
      { userId: binding.ownerId, threadId: binding.threadId },
      window,
      { ...message, content: this.wordsOf(message) },
    );
  }

  /** The editor text travels beside the prompt; a file made from "this" needs it in the message the file step reads. */
  private withEditorContext(window: ChatMessage[], message: ChatMessage): ChatMessage[] {
    const editor = readRunCarriers(message).workspaceContext;
    return editor === undefined
      ? window
      : window.map((row) =>
          row.id === message.id ? { ...row, content: `${row.content}\n\n${editor}` } : row,
        );
  }

  private stepOf(message: ChatMessage, outcome: FileTurnOutcome): RuntimeV2ChatFileStep {
    if (outcome.kind === FileTurnOutcomeKind.REPLY) {
      return {
        kind: 'reply',
        response: outcome.reply.response,
        metadata: outcome.reply.metadata as JsonObject,
      };
    }
    const own = (message.metadata as Record<string, unknown> | null)?.['fileIds'];
    const fileIds = withArchiveFileIds(
      Array.isArray(own) ? (own as string[]) : undefined,
      outcome.fileIds,
    );
    return {
      kind: 'continue',
      ...(fileIds === undefined ? {} : { fileIds }),
      ...(outcome.kind === FileTurnOutcomeKind.WORK ? { work: outcome.work } : {}),
    };
  }

  /** The file job of chat: the same wait limit, and the run's Stop reaches it through the thread's Stop key. */
  private async handleFiles(
    binding: RuntimeV2BoundInput,
    request: FileTurnRequest,
  ): Promise<FileTurnOutcome> {
    const work = async (): Promise<FileTurnOutcome> => {
      const job = openFileJob(
        this.cancellation,
        binding.threadId,
        readChatSetting(this.settings, chatSettingsRegistry.settings.fileTurnMaxWaitMs),
      );
      try {
        return await runFileJob(job, () => this.fileTurn.handle(request));
      } finally {
        job.close();
      }
    };
    if (this.runStop === undefined) return work();
    return this.runStop.guard(binding, async (signal) => {
      const owned =
        this.cancellation.getController(binding.threadId) === undefined
          ? this.cancellation.register(binding.threadId)
          : undefined;
      const stop = (): void => owned?.abort();
      signal.addEventListener('abort', stop, { once: true });
      try {
        return await work();
      } finally {
        signal.removeEventListener('abort', stop);
        if (owned !== undefined && this.cancellation.getController(binding.threadId) === owned) {
          this.cancellation.release(binding.threadId);
        }
      }
    });
  }

  private scoped<T>(
    payload: MessageRoutedData,
    threadRoutingMode: string | null | undefined,
    work: () => Promise<T>,
  ): Promise<T> {
    return runInLocalOnlyScope(localOnlyTurnOf(payload.routingMode, threadRoutingMode, []), work);
  }
}
