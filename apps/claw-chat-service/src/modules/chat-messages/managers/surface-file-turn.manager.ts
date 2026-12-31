import { randomUUID } from 'node:crypto';

import { Injectable, Logger, Optional } from '@nestjs/common';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { CachedSettingsReader } from '@claw/shared-settings';
import { EventPattern, type TurnIntentPayload } from '@claw/shared-types';

import { type ChatMessage, MessageRole, RoutingMode } from '../../../generated/prisma';
import { THREAD_HISTORY_FETCH_LIMIT } from '../../../common/constants';
import { TurnIntentClient } from '../../file-turn/clients/turn-intent.client';
import { FILE_TURN_MODEL, FILE_TURN_PROVIDER } from '../../file-turn/constants/file-turn.constants';
import { FileRefsManager } from '../../file-turn/managers/file-refs.manager';
import { FileTurnManager } from '../../file-turn/managers/file-turn.manager';
import { fileTurnLocale } from '../../file-turn/utilities/file-turn-locale.utility';
import { fileTurnReply, fileTurnText } from '../../file-turn/utilities/file-turn-reply.utility';
import { waitsForFilePassword } from '../../file-turn/utilities/file-turn-state.utility';
import { chatSettingsRegistry } from '../../tunable-settings/settings/chat.settings';
import { readChatSetting } from '../../tunable-settings/utilities/chat-setting-reader.utility';
import { ChatMessagesRepository } from '../repositories/chat-messages.repository';
import { TurnClientStore } from '../repositories/turn-client.store';
import { ChatStreamService } from '../services/chat-stream.service';
import type { MessageRoutedData } from '../types/execution.types';
import type {
  SurfaceFileTurnAnswer,
  SurfaceFileTurnRequest,
  SurfaceTurnReader,
} from '../types/surface-file-turn.types';
import { readPasswords } from '../utilities/archive-password.utility';
import { askedForAPassword, lastArchiveResult } from '../utilities/archive-turn.utility';
import { resolveRoutingContent } from '../utilities/attachment-only-turn.utility';
import { currentDeepResearchScope } from '../utilities/deep-research-surface-scope.utility';
import { currentLocalOnlyTurn } from '../utilities/local-only-turn.utility';
import { pluginRefsMetadata } from '../utilities/plugin-refs.utility';
import { previousTurnKind } from '../utilities/turn-intent.utility';
import { appLanguageField } from '../utilities/user-message-metadata.utility';
import type { InputJsonValue } from '../../../common/types/database-json.types';

/**
 * The file turn of normal chat for Compare, Consensus, Escalation and the labs (rule 59). A file is
 * not something several models can compare, so it is made once, as a chat turn of the thread: the
 * send is stored and answered at once, and the file is made by the same routed turn as in chat, which
 * survives a restart and hears Stop. Nothing of the work happens inside the send's own request.
 */
@Injectable()
export class SurfaceFileTurnManager {
  private readonly logger = new Logger(SurfaceFileTurnManager.name);

  constructor(
    private readonly fileTurn: FileTurnManager,
    private readonly refs: FileRefsManager,
    private readonly intents: TurnIntentClient,
    private readonly messages: ChatMessagesRepository,
    private readonly stream: ChatStreamService,
    private readonly rabbit: RabbitMQService,
    @Optional() private readonly turnClients?: TurnClientStore,
    @Optional() private readonly tunables?: CachedSettingsReader,
  ) {}

  /** Null when the send is not a file request: the surface runs its models as before. */
  async answer(send: SurfaceFileTurnRequest): Promise<SurfaceFileTurnAnswer | null> {
    // A run made from a Deep research job answers from its sources.
    if (currentDeepResearchScope() !== undefined) {
      return null;
    }
    const recent =
      send.threadId === undefined
        ? []
        : await this.messages.findRecentByThreadId(send.threadId, THREAD_HISTORY_FETCH_LIMIT);
    const before = [...recent].reverse();
    const metadata = {
      ...(send.fileIds === undefined || send.fileIds.length === 0 ? {} : { fileIds: send.fileIds }),
      ...pluginRefsMetadata(send.pluginRefs),
      ...appLanguageField(),
      ...(this.answersPassword(before, send.content) ? { answersArchivePassword: true } : {}),
    };
    // Read as if it were stored already: a send that is not file work leaves no row behind.
    const draft = {
      id: randomUUID(),
      threadId: send.threadId ?? '',
      role: MessageRole.USER,
      content: send.content,
      metadata,
    } as unknown as ChatMessage;
    const window = [...before, draft];
    const turnIntent = await this.readIntent(send, window, draft);
    const isFileWork = await this.fileTurn.claims({
      userId: send.userId,
      threadId: send.threadId ?? '',
      messages: window,
      turnIntent,
      isGenerationTurn: false,
      isMediaTurn: false,
    });
    return isFileWork ? this.start(send, draft, turnIntent) : null;
  }

  private answersPassword(before: readonly ChatMessage[], content: string): boolean {
    return (
      (askedForAPassword(lastArchiveResult(before)) || waitsForFilePassword(before)) &&
      readPasswords(content, true).hidden.length > 0
    );
  }

  /** Routing's reading of a turn that was not routed as a chat message (a surface send, an agent chat run). */
  async readIntent(
    send: SurfaceTurnReader,
    window: readonly ChatMessage[],
    draft: ChatMessage,
  ): Promise<TurnIntentPayload | undefined> {
    const { userId, threadId } = send;
    const message = resolveRoutingContent(draft.content, draft.metadata);
    // An emoji or punctuation asks for nothing, so no model is called to read it.
    if (!/[\p{L}\p{N}]/u.test(message)) {
      return undefined;
    }
    const fileManifest = await this.refs.manifest(userId, window);
    const attached = fileManifest.items.flatMap(({ handle, mimeType }) =>
      handle.startsWith('ATT') && mimeType !== undefined ? [mimeType] : [],
    );
    const previous = previousTurnKind(window);
    return this.intents.read(
      {
        userId,
        ...(threadId === undefined ? {} : { threadId }),
        message,
        ...(previous === undefined ? {} : { previousTurnKind: previous }),
        ...(attached.length === 0 ? {} : { attachmentMimeTypes: attached }),
        ...(currentLocalOnlyTurn() === undefined ? {} : { localOnly: true }),
        fileManifest,
      },
      readChatSetting(this.tunables, chatSettingsRegistry.settings.surfaceFileReadWaitMs),
    );
  }

  /** Stores the send first, then hands it to the routed turn of normal chat. */
  private async start(
    send: SurfaceFileTurnRequest,
    draft: ChatMessage,
    turnIntent: TurnIntentPayload | undefined,
  ): Promise<SurfaceFileTurnAnswer> {
    const threadId = send.threadId ?? (await send.openThread());
    const user = await this.messages.create({
      id: draft.id,
      threadId,
      role: 'USER',
      content: send.content,
      metadata: draft.metadata as InputJsonValue,
    });
    // Saved before the event goes out: the answer has no token to read it from.
    await this.turnClients?.remember(user.id);
    const turn: MessageRoutedData = {
      messageId: user.id,
      threadId,
      selectedProvider: FILE_TURN_PROVIDER,
      selectedModel: FILE_TURN_MODEL,
      routingMode: currentLocalOnlyTurn() === undefined ? RoutingMode.AUTO : RoutingMode.LOCAL_ONLY,
      timestamp: new Date().toISOString(),
      fileTurnOnly: true,
      ...(turnIntent === undefined ? {} : { turnIntent }),
    };
    try {
      await this.rabbit.publishConfirmed(EventPattern.MESSAGE_ROUTED, turn);
    } catch (error: unknown) {
      this.logger.error(`start: not queued - ${error instanceof Error ? error.message : 'error'}`);
      await this.storeNotStarted(threadId, user, turnIntent);
    }
    return { messageId: user.id, threadId, prompt: send.content, fileAnswer: true };
  }

  /** The broker took nothing, so no turn will answer: the message gets its answer here. */
  private async storeNotStarted(
    threadId: string,
    user: ChatMessage,
    turnIntent: TurnIntentPayload | undefined,
  ): Promise<void> {
    const locale = fileTurnLocale(turnIntent?.file?.language, user, [user]);
    const { response, metadata } = fileTurnReply(fileTurnText('notFinished', locale), Date.now());
    await this.messages.create({
      threadId,
      role: 'ASSISTANT',
      content: response.content,
      provider: response.provider,
      model: response.model,
      latencyMs: response.latencyMs,
      metadata: metadata as InputJsonValue,
    });
    this.stream.emitCompletion(threadId, response.provider, response.model);
  }
}
