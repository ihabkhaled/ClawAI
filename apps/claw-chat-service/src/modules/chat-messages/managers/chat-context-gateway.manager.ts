import { Injectable, Logger, Optional } from '@nestjs/common';

import { type ChatMessage, type ChatThread } from '../../../generated/prisma';
import { THREAD_HISTORY_FETCH_LIMIT } from '../../../common/constants/execution.constants';
import { ChatMessagesRepository } from '../repositories/chat-messages.repository';
import { ChatThreadsRepository } from '../../chat-threads/repositories/chat-threads.repository';
import { ModelContextWindowClient } from '../clients/model-context-window.client';
import {
  type ChatContextBundle,
  type ChatContextRequest,
  type ContextLaneTarget,
} from '../types/chat-context-gateway.types';
import { type ThreadSettings } from '../types/execution.types';
import { withAttachmentOnlyUserTurn } from '../utilities/attachment-only-turn.utility';
import { injectResearchEvidenceIntoContext } from '../utilities/research-prompt.utility';
import { PLUGIN_TOOL_SURFACES } from '../constants/plugin-tools.constants';
import { currentLocalOnlyTurn } from '../utilities/local-only-turn.utility';
import {
  labRunIdOf,
  pluginRefsFor,
  withPlatformCards,
  withPluginRefs,
} from '../utilities/plugin-refs.utility';
import { latestTurnTexts } from '../utilities/platform-need.utility';
import { resolveModelTokenBudget } from '../utilities/model-token-budget.utility';
import { isPaygExemptProvider } from '../utilities/payg-metering.utility';
import type { FencedWorkspaceContext } from '../types/runtime-v2-workspace-context.types';
import { fenceWorkspaceContext } from '../utilities/runtime-v2-workspace-context-block.utility';
import { taintFlagOf } from '../utilities/plugin-taint.utility';
import { ContextAssemblyManager } from './context-assembly.manager';
import { MediaLinkManager } from './media-link.manager';
import { PlatformNeedManager } from './platform-need.manager';
import { MEDIA_LINK_SURFACES } from '../constants/media-link.constants';
import { type AssembledContext } from '../types/context.types';
import { type SearchLinksRequest, type StoredMediaLink } from '../types/media-link-turn.types';
import { MediaLinkOrigin } from '../../../common/enums/media-link-origin.enum';
import {
  carriesMediaLink as carries,
  hasPreparedMediaLinks,
  isFollowUpCandidate,
  keepingMediaLinks,
  mediaLinkAddress,
  pastedMediaCandidates,
  searchMediaCandidates,
  storedMediaLinksOf,
  threadMediaLinks,
  urlsOfEvidenceBlock,
  withMediaLinkMetadata,
} from '../utilities/media-link.utility';
import type { InputJsonValue, JsonValue } from '../../../common/types/database-json.types';

/**
 * The one way to ask "what should this model see?".
 *
 * Every surface in this platform needs the same answer — the conversation, the
 * user's memories, their attachments, relevant previous threads, research
 * evidence, the model's real context window — and until this existed each one
 * re-derived it, or did not:
 *
 *  - Compare, Consensus and Escalation each carried a BYTE-FOR-BYTE copy of the
 *    same eighteen-line builder.
 *  - The seven lab modes (Repair, Decompose, Best-of-N, Verifier, Pipeline,
 *    Cost-Ensemble, Role Pack) sent the user's raw string to a model with no
 *    history, no files, no memory and no system prompt.
 *  - The judge and critic REPLACED the conversation with a single synthetic
 *    message, so they judged an answer without seeing the question it answered.
 *  - The coding agent passed `undefined` for attachments and cross-thread
 *    context for months, silently, because the arguments are positional.
 *
 * Those are four shapes of one defect: context was a thing each caller
 * remembered to fetch, rather than a thing the platform provides. A surface now
 * says who it is and what it is about; everything else is this manager's job.
 *
 * It deliberately does NOT call a model. Assembling context and spending money
 * are separate concerns, and keeping them separate is what lets the judge reuse
 * the exact bundle its generator saw.
 */
@Injectable()
export class ChatContextGatewayManager {
  private readonly logger = new Logger(ChatContextGatewayManager.name);
  private readonly searchReads = new Map<string, Promise<AssembledContext>>();

  constructor(
    private readonly chatMessagesRepository: ChatMessagesRepository,
    private readonly chatThreadsRepository: ChatThreadsRepository,
    private readonly contextAssemblyManager: ContextAssemblyManager,
    private readonly modelContextWindow: ModelContextWindowClient,
    /** Platform links (ADR-271). Optional so a hand-built gateway (specs) reads none. */
    @Optional() private readonly mediaLinks?: MediaLinkManager,
    /** Platform tools chosen from the message, and the "connect first" card. Optional so a hand-built gateway (specs) offers none. */
    @Optional() private readonly platformNeed?: PlatformNeedManager,
  ) {}

  async build(request: ChatContextRequest): Promise<ChatContextBundle> {
    const { messages, thread } = await this.loadThreadMaterial(request);
    const loaded = this.windowAt(messages, request.routedMessageId);
    const { windowed, linkedFileIds } = await this.withLinksRead(request, loaded);

    const baseSettings = this.extractThreadSettings(thread);
    const withReserve = this.withCallLimits(baseSettings, request);
    const threadSettings =
      request.provider === undefined && request.laneTargets !== undefined
        ? await this.withSmallestLaneWindow(withReserve, request.laneTargets)
        : await this.withModelContextWindow(withReserve, request.provider, request.model);

    // A caller's explicit list wins: a lab mode receives attachments on its DTO
    // before any message row carries them.
    const fileIds = [
      ...new Set([...(request.fileIds ?? this.latestUserFileIds(windowed)), ...linkedFileIds]),
    ];

    // Client-supplied text, fenced as untrusted data and fitted to the window BEFORE history is budgeted, so what it
    // takes comes out of history (like an attachment) instead of overrunning the model.
    const workspace = this.fenceWorkspaceContext(request.workspaceContext, threadSettings);

    const context = await this.contextAssemblyManager.assemble(
      request.userId,
      windowed,
      workspace === undefined
        ? threadSettings
        : { ...threadSettings, reservedPromptTokens: workspace.tokens },
      thread?.contextPackIds ? [...thread.contextPackIds] : undefined,
      fileIds.length > 0 ? fileIds : undefined,
      request.research,
      request.routingMode,
    );

    this.logger.debug(
      `build: surface=${request.surface} thread=${request.threadId ?? 'none'} ` +
        `history=${String(windowed.length)} files=${String(fileIds.length)} ` +
        `memories=${String(context.memories.length)} ` +
        `crossThread=${String(context.crossThread?.selections.length ?? 0)}`,
    );

    // Evidence first (prepended, matching the compare/consensus/escalation
    // shape), then a persona (appended). Both are ADDED to the user's own
    // instructions, never swapped for them — replacing the system prompt is
    // precisely how the judge stopped knowing what the user had asked the
    // model to be.
    const withEvidence = injectResearchEvidenceIntoContext(
      this.withAttachmentOnlyTurn(context),
      request.researchEvidenceInstruction ?? '',
    );

    const pluginRefs = PLUGIN_TOOL_SURFACES.has(request.surface)
      ? pluginRefsFor(request.pluginRefs, this.latestUserMetadata(windowed))
      : [];

    // One run id for the whole request: every lane, tier, step and retry that builds a context for the same user
    // message gets the same one, so plugin-service makes a change once (finding B1).
    const runId = labRunIdOf(latestTurnTexts(windowed).id);
    const withRefs = withPluginRefs(
      {
        ...this.withPersona(
          this.withPersona(withEvidence, workspace?.block),
          request.personaInstruction,
        ),
        // The run's one taint flag (N1): every step, lane and continuation built from this bundle shares it.
        pluginTaint: taintFlagOf(withEvidence),
        platformSurface: request.surface,
        ...this.localOnlyMediaPart(),
      },
      pluginRefs,
      { ...(request.threadId === null ? {} : { threadId: request.threadId }), runId },
    );
    const answerContext = await this.withPlatforms(
      request,
      windowed,
      withPlatformCards(withRefs, this.latestUserMetadata(windowed)),
      runId,
    );

    return {
      context: answerContext,
      thread,
      threadSettings,
      messages: windowed,
      fileIds,
      latestUserMetadata: this.latestUserMetadata(windowed),
    };
  }

  /** Every other chat mode: the same platform decision as normal chat, once per message (rule 59). */
  private async withPlatforms(
    request: ChatContextRequest,
    windowed: ChatMessage[],
    context: AssembledContext,
    runId: string,
  ): Promise<AssembledContext> {
    if (this.platformNeed === undefined) return context;
    const turn = latestTurnTexts(windowed);
    return this.platformNeed.prepare({
      context,
      userId: request.userId,
      threadId: request.threadId,
      messageId: turn.id,
      surface: request.surface,
      text: turn.text,
      previousText: turn.previousText,
      previousPlatforms: turn.previousPlatforms,
      runId,
    });
  }

  /**
   * Reads the platform links of the turn's own prompt (and of a lab's search evidence) once, stores them on the user
   * turn, and attaches any downloaded video. The stored row is what a follow-up reads again.
   */
  private async withLinksRead(
    request: ChatContextRequest,
    windowed: ChatMessage[],
  ): Promise<{ windowed: ChatMessage[]; linkedFileIds: string[] }> {
    const unchanged = { windowed, linkedFileIds: [] };
    const latest = [...windowed].reverse().find((message) => message.role === 'USER');
    if (
      this.mediaLinks === undefined ||
      request.threadId === null ||
      latest === undefined ||
      !(MEDIA_LINK_SURFACES.has(request.surface) || request.linkText !== undefined) ||
      hasPreparedMediaLinks(latest.metadata)
    ) {
      return unchanged;
    }
    const words = request.linkText ?? latest.content;
    const searchUrls = urlsOfEvidenceBlock(request.researchEvidenceInstruction ?? '');
    const known = threadMediaLinks(windowed);
    // A follow-up with no link may still need to see one the thread only read.
    if (
      pastedMediaCandidates(words).length === 0 &&
      searchUrls.length === 0 &&
      !known.some(isFollowUpCandidate)
    ) {
      return unchanged;
    }
    const turn = await this.mediaLinks.prepare({
      userId: request.userId,
      threadId: request.threadId,
      text: words,
      searchUrls,
      known,
    });
    const stored = await this.storeLinks(latest, turn.links, turn.fileIds);
    return {
      windowed: windowed.map((message) => (message.id === latest.id ? stored : message)),
      linkedFileIds: turn.fileIds,
    };
  }

  private async storeLinks(
    message: ChatMessage,
    links: Parameters<typeof withMediaLinkMetadata>[1],
    fileIds: readonly string[],
  ): Promise<ChatMessage> {
    let metadata: Record<string, unknown> = withMediaLinkMetadata(
      message.metadata as Record<string, unknown> | null,
      links,
      fileIds,
    );
    try {
      // Reading links is slow: the row is read again, and an edited message is left to its edit.
      const current = await this.chatMessagesRepository.findById(message.id);
      if (current === null || (current?.content ?? message.content) !== message.content) {
        return message;
      }
      metadata = keepingMediaLinks(current?.metadata, metadata);
      await this.chatMessagesRepository.updateMetadata(message.id, metadata as InputJsonValue);
    } catch (error: unknown) {
      this.logger.warn(`storeLinks: ${error instanceof Error ? error.message : 'unknown'}`);
    }
    return { ...message, metadata: metadata as JsonValue };
  }

  /**
   * A search that runs after the context is built (Compare and Consensus research, a promised search, a model's own
   * `web_search`, search-first): the videos among its results are read and added to that context. One at a time per
   * thread, so lanes searching side by side read and download a video once. Never throws.
   */
  async withSearchLinks(request: SearchLinksRequest): Promise<AssembledContext> {
    const previous = this.searchReads.get(request.threadId) ?? Promise.resolve();
    const current = previous.then(async () => this.readSearchLinks(request));
    this.searchReads.set(request.threadId, current);
    try {
      return await current;
    } finally {
      if (this.searchReads.get(request.threadId) === current) {
        this.searchReads.delete(request.threadId);
      }
    }
  }

  private async readSearchLinks(request: SearchLinksRequest): Promise<AssembledContext> {
    const { context, userId, question } = request;
    const manager = this.mediaLinks;
    if (manager === undefined) {
      return context;
    }
    try {
      const messages = await this.chatMessagesRepository.findRecentByThreadId(
        request.threadId,
        THREAD_HISTORY_FETCH_LIMIT,
      );
      const chronological = [...messages].reverse();
      const latest = [...chronological].reverse().find((message) => message.role === 'USER');
      if (latest === undefined) {
        return context;
      }
      const found = searchMediaCandidates(request.urls, pastedMediaCandidates(latest.content));
      const stored = storedMediaLinksOf(latest.metadata);
      const matches = (link: StoredMediaLink, url: string): boolean =>
        link.url === url || mediaLinkAddress(link) === url;
      const fresh = found.filter((url) => !stored.some((link) => matches(link, url)));
      const read = await this.readFresh(manager, request, latest, chronological, fresh);
      // Another lane or an earlier search of this message may have read it: this context still needs it.
      const added = [
        ...stored.filter(
          (link) => found.some((url) => matches(link, url)) && !carries(context, link.url),
        ),
        ...read,
      ];
      return added.length === 0
        ? context
        : await this.contextAssemblyManager.withLinkedMedia(
            context,
            userId,
            added,
            request.settings,
            question,
          );
    } catch (error: unknown) {
      this.logger.warn(`readSearchLinks: ${error instanceof Error ? error.message : 'unknown'}`);
      return context;
    }
  }

  private async readFresh(
    manager: MediaLinkManager,
    request: SearchLinksRequest,
    latest: ChatMessage,
    chronological: ChatMessage[],
    urls: readonly string[],
  ): Promise<StoredMediaLink[]> {
    if (urls.length === 0) {
      return [];
    }
    const stored = storedMediaLinksOf(latest.metadata);
    const turn = await manager.prepare({
      userId: request.userId,
      threadId: request.threadId,
      text: request.question,
      searchUrls: urls,
      known: threadMediaLinks(chronological),
      searchOnly: true,
      searchWatched: stored.filter(
        (link) => link.origin === MediaLinkOrigin.SEARCH && link.fileId !== undefined,
      ).length,
    });
    // A third spelling of a video the message already has is not a second link.
    const taken = new Set(stored.map(mediaLinkAddress));
    const added = turn.links.filter((link) => !taken.has(mediaLinkAddress(link)));
    if (added.length > 0) {
      await this.storeLinks(latest, [...stored, ...added], turn.fileIds);
    }
    return added;
  }

  // Inside a local-only run (a lab on such a conversation) only local helpers may read attachments.
  private localOnlyMediaPart(): { mediaLocalOnly?: true } {
    return currentLocalOnlyTurn() === undefined ? {} : { mediaLocalOnly: true };
  }

  private async loadThreadMaterial(
    request: ChatContextRequest,
  ): Promise<{ messages: ChatMessage[]; thread: ChatThread | null }> {
    if (request.threadId === null) {
      return { messages: [], thread: null };
    }
    // Both reads at once. Sequential awaits here cost a round trip on every
    // turn of every surface, which is the kind of latency nobody attributes to
    // the thing that caused it.
    const limit = request.historyLimit ?? THREAD_HISTORY_FETCH_LIMIT;
    const [rows, thread] = await Promise.all([
      this.chatMessagesRepository.findRecentByThreadId(request.threadId, limit),
      this.chatThreadsRepository.findById(request.threadId),
    ]);
    const messages = [...rows].reverse();
    const { pinnedMessageId } = request;
    const threadId = request.threadId;
    if (pinnedMessageId === undefined) {
      return { messages, thread };
    }
    return {
      messages: await this.withPinnedMessage(messages, pinnedMessageId, threadId, limit),
      thread,
    };
  }

  /**
   * Puts the pinned message first when newer rows pushed it out of the window.
   *
   * The oldest other row makes room, so the window never grows past `limit`.
   * A message of another thread is refused and a missing one is skipped: the
   * turn goes on with the plain window rather than failing.
   */
  private async withPinnedMessage(
    messages: ChatMessage[],
    pinnedMessageId: string,
    threadId: string,
    limit: number,
  ): Promise<ChatMessage[]> {
    if (messages.some((message) => message.id === pinnedMessageId)) {
      return messages;
    }
    const pinned = await this.chatMessagesRepository.findById(pinnedMessageId);
    if (pinned === null || pinned.threadId !== threadId) {
      return messages;
    }
    const room = Math.max(limit - 1, 0);
    return [pinned, ...messages.slice(Math.max(messages.length - room, 0))];
  }

  /**
   * History up to and including the routed message.
   *
   * Re-running an older turn must see what that turn saw. Without this a repair
   * or a verifier pass would read everything said since, including the answer
   * it is supposed to be judging.
   */
  private windowAt(messages: ChatMessage[], routedMessageId: string | undefined): ChatMessage[] {
    if (routedMessageId === undefined) {
      return messages;
    }
    // Matched by id alone, not `id && role === 'USER'`. Chat windows at the
    // routed user turn, but Repair windows at the ASSISTANT message it is
    // rewriting — and a USER-only match silently fell through to the whole
    // conversation, handing the repairer the very answers it was meant to be
    // replacing.
    const index = messages.findIndex((message) => message.id === routedMessageId);
    return index < 0 ? messages : messages.slice(0, index + 1);
  }

  private extractThreadSettings(thread: ChatThread | null): ThreadSettings | undefined {
    return !thread
      ? undefined
      : {
          systemPrompt: thread.systemPrompt,
          temperature: thread.temperature,
          maxTokens: thread.maxTokens,
          judgeModel: thread.judgeModel,
          useCrossThreadContext: thread.useCrossThreadContext,
          // Same flags the classic chat path passes (chat-messages.service).
          // Omitted, the assembler's `!== false` reads them as on.
          useMemory: thread.useMemory,
          useContext: thread.useContext,
          criticEnabled: thread.criticEnabled,
          criticModel: thread.criticModel,
          qualityThreshold: thread.qualityThreshold,
          maxReRouteAttempts: thread.maxReRouteAttempts,
        };
  }

  /** The answer reserve and the ceiling on other conversations this call names, over the thread's own settings. */
  private withCallLimits(
    settings: ThreadSettings | undefined,
    { maxOutputTokens, crossThreadMaxTokens }: ChatContextRequest,
  ): ThreadSettings | undefined {
    if (maxOutputTokens === undefined && crossThreadMaxTokens === undefined) {
      return settings;
    }
    return {
      ...settings,
      ...(maxOutputTokens === undefined ? {} : { maxTokens: maxOutputTokens }),
      ...(crossThreadMaxTokens === undefined ? {} : { crossThreadMaxTokens }),
    };
  }

  /**
   * The model's real context window, not the conservative default.
   *
   * Omitting this is not cosmetic: `resolveModelTokenBudget` falls back to a
   * deliberately small window, so a surface that skips it budgets a 1M-token
   * model as if it were tiny and throws away history it had room for. The
   * coding agent did exactly that.
   */
  private async withModelContextWindow(
    settings: ThreadSettings | undefined,
    provider: string | undefined,
    model: string | undefined,
  ): Promise<ThreadSettings | undefined> {
    if (provider === undefined || model === undefined) {
      return settings;
    }
    const contextWindowTokens = await this.modelContextWindow.findContextWindowTokens(
      provider,
      model,
    );
    return { ...(settings ?? {}), provider, contextWindowTokens };
  }

  /**
   * The smallest real window among the lanes one shared context is sent to.
   *
   * Compare used to name no model here at all, so every lane — a 1M-token one
   * included — was budgeted at the conservative 8k fallback. The smallest lane
   * decides because the one context goes to all of them. If ANY lane's window
   * is unknown the conservative fallback stays: the unknown lane may be the
   * small one, and overfilling it fails that lane at the provider.
   */
  private async withSmallestLaneWindow(
    settings: ThreadSettings | undefined,
    lanes: readonly ContextLaneTarget[],
  ): Promise<ThreadSettings | undefined> {
    if (lanes.length === 0) {
      return settings;
    }
    // Only when every lane is local does the plan's input limit not reach the shared prompt.
    const local = lanes.every((lane) => isPaygExemptProvider(lane.provider))
      ? { provider: lanes[0]?.provider }
      : {};
    const windows = await Promise.all(
      lanes.map(async (lane) =>
        this.modelContextWindow.findContextWindowTokens(lane.provider, lane.model),
      ),
    );
    const known = windows.filter((tokens): tokens is number => tokens !== null && tokens > 0);
    if (known.length !== windows.length) {
      this.logger.log(
        `withSmallestLaneWindow: ${String(windows.length - known.length)}/${String(windows.length)} lane window(s) unknown — keeping the conservative window`,
      );
      return { ...(settings ?? {}), ...local };
    }
    const contextWindowTokens = Math.min(...known);
    this.logger.log(
      `withSmallestLaneWindow: ${String(lanes.length)} lanes budgeted at the smallest window=${String(contextWindowTokens)}`,
    );
    return { ...(settings ?? {}), ...local, contextWindowTokens };
  }

  private latestUserFileIds(messages: ChatMessage[]): string[] {
    const latest = [...messages].reverse().find((message) => message.role === 'USER');
    const metadata = latest?.metadata as Record<string, unknown> | null;
    const fileIds = metadata?.['fileIds'];
    return Array.isArray(fileIds) ? (fileIds as string[]) : [];
  }

  private latestUserMetadata(messages: ChatMessage[]): Record<string, unknown> | null {
    const latest = [...messages].reverse().find((message) => message.role === 'USER');
    return (latest?.metadata as Record<string, unknown> | null) ?? null;
  }

  /**
   * The user's empty turn, spelled out as the request it is.
   *
   * Every lab stage, judge and synthesis appends its own prompt after the
   * user's turn, so the builders' final-turn rewrite (rule 42 §18) never saw
   * an attachment-only send: the stage read an empty user message and never
   * learned the attachment was the question. Rewritten here, once, for every
   * surface — never in storage (`messages` stays what is stored).
   */
  private withAttachmentOnlyTurn(
    context: ChatContextBundle['context'],
  ): ChatContextBundle['context'] {
    const threadMessages = withAttachmentOnlyUserTurn(context.threadMessages, context);
    return threadMessages === context.threadMessages ? context : { ...context, threadMessages };
  }

  /** The fenced block of a run's workspace context, sized by what the model's window leaves after the answer. */
  private fenceWorkspaceContext(
    text: string | undefined,
    settings: ThreadSettings | undefined,
  ): FencedWorkspaceContext | undefined {
    if (text === undefined) return undefined;
    const { availableInputTokens } = resolveModelTokenBudget({
      contextWindowTokens: settings?.contextWindowTokens ?? null,
      provider: settings?.provider ?? null,
      requestedOutputTokens: settings?.maxTokens ?? null,
      systemOverheadTokens: 0,
      toolOverheadTokens: 0,
    });
    return fenceWorkspaceContext(text, availableInputTokens);
  }

  private withPersona(
    context: ChatContextBundle['context'],
    personaInstruction: string | undefined,
  ): ChatContextBundle['context'] {
    if (personaInstruction === undefined || personaInstruction.trim().length === 0) {
      return context;
    }
    const existing = context.systemPrompt;
    return {
      ...context,
      systemPrompt:
        existing === null || existing.trim().length === 0
          ? personaInstruction
          : `${existing}\n\n${personaInstruction}`,
    };
  }
}
