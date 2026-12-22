import { Injectable } from '@nestjs/common';

import { type ChatMessage, MessageRole, type Prisma } from '../../../generated/prisma';
import { ChatThreadsRepository } from '../../chat-threads/repositories/chat-threads.repository';
import { THREAD_HISTORY_FETCH_LIMIT } from '../../../common/constants';
import { ChatMessagesRepository } from '../repositories/chat-messages.repository';
import { ChatStreamService } from '../services/chat-stream.service';
import type { LinkFileReply } from '../types/link-file-turn.types';
import type {
  SurfaceFileTurnAnswer,
  SurfaceFileTurnRequest,
} from '../types/surface-file-turn.types';
import { buildGenerationMetaPart } from '../utilities/answer-outcome-metadata.utility';
import { currentDeepResearchScope } from '../utilities/deep-research-surface-scope.utility';
import { pluginRefsMetadata } from '../utilities/plugin-refs.utility';
import { LinkFileTurnManager } from './link-file-turn.manager';

/**
 * The linked or attached file step of normal chat (ADR-315), for Compare, Consensus and Escalation
 * (rule 59). Handing back a file is not something several models can compare, so the platform
 * answers once and no model runs; the reply is stored in the thread like a chat reply.
 */
@Injectable()
export class SurfaceFileTurnManager {
  constructor(
    private readonly linkFileTurn: LinkFileTurnManager,
    private readonly messages: ChatMessagesRepository,
    private readonly threads: ChatThreadsRepository,
    private readonly stream: ChatStreamService,
  ) {}

  /** Null when the send is not a file request: the surface runs its models as before. */
  async answer(send: SurfaceFileTurnRequest): Promise<SurfaceFileTurnAnswer | null> {
    // A run made from a Deep research job answers from its sources.
    if (currentDeepResearchScope() !== undefined) {
      return null;
    }
    const metadata = {
      ...(send.fileIds === undefined || send.fileIds.length === 0 ? {} : { fileIds: send.fileIds }),
      ...pluginRefsMetadata(send.pluginRefs),
    };
    const recent = await this.messages.findRecentByThreadId(
      send.threadId,
      THREAD_HISTORY_FETCH_LIMIT,
    );
    const draft = { role: MessageRole.USER, content: send.content, metadata } as unknown;
    const reply = await this.linkFileTurn.handle({
      userId: send.userId,
      threadId: send.threadId,
      messages: [...[...recent].reverse(), draft as ChatMessage],
      isGenerationTurn: false,
    });
    return reply === null ? null : this.store(send, metadata, reply);
  }

  private async store(
    send: SurfaceFileTurnRequest,
    metadata: Record<string, unknown>,
    reply: LinkFileReply,
  ): Promise<SurfaceFileTurnAnswer> {
    const { threadId, content } = send;
    const { response } = reply;
    const user = await this.messages.create({
      threadId,
      role: 'USER',
      content,
      metadata: metadata as Prisma.InputJsonValue,
    });
    await this.messages.create({
      threadId,
      role: 'ASSISTANT',
      content: response.content,
      provider: response.provider,
      model: response.model,
      latencyMs: response.latencyMs,
      metadata: {
        ...buildGenerationMetaPart(response),
        ...reply.metadata,
      } as Prisma.InputJsonValue,
    });
    await this.threads.update(threadId, {
      lastProvider: response.provider,
      lastModel: response.model,
    });
    this.stream.emitCompletion(threadId, response.provider, response.model);
    return { messageId: user.id, threadId, prompt: content, fileAnswer: true };
  }
}
