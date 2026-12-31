import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { BusinessException, EntityNotFoundException } from '../../../common/errors';
import { ChatThreadsRepository } from '../../chat-threads/repositories/chat-threads.repository';
import {
  REPLY_CHOICE_CLOSED_CODE,
  REPLY_CHOICE_OFF_CODE,
  REPLY_NOT_PICKABLE_CODE,
} from '../constants/reply-choice.constants';
import { ReplyChoiceOutcome } from '../enums/reply-choice-outcome.enum';
import { ReplyChoiceRepository } from '../repositories/reply-choice.repository';
import type { ReplyChoiceRequest, ReplyChoiceResult } from '../types/reply-choice.types';
import { isReplyChoiceOn } from '../utilities/reply-choice.utility';

/** "Use this reply" on a comparison inside a chat (ADR-351). No model is called and nothing is charged. */
@Injectable()
export class ReplyChoiceService {
  private readonly logger = new Logger(ReplyChoiceService.name);

  constructor(
    private readonly replies: ReplyChoiceRepository,
    private readonly threads: ChatThreadsRepository,
    private readonly settings: CachedSettingsReader,
  ) {}

  async choose(request: ReplyChoiceRequest): Promise<ReplyChoiceResult> {
    const { threadId, messageId, userId } = request;
    const thread = await this.threads.findById(threadId);
    // One answer for "no such thread" and "someone else's".
    if (thread?.userId !== userId) {
      throw new EntityNotFoundException('ChatThread', threadId);
    }
    if (!isReplyChoiceOn(this.settings)) {
      throw new BusinessException(
        'Choosing a reply is switched off',
        REPLY_CHOICE_OFF_CODE,
        HttpStatus.FORBIDDEN,
      );
    }
    const outcome = await this.replies.choose(request);
    this.logger.log(`choose: thread=${threadId} message=${messageId} outcome=${outcome}`);
    switch (outcome) {
      case ReplyChoiceOutcome.STORED:
        return { threadId, chosenMessageId: messageId };
      case ReplyChoiceOutcome.NOT_FOUND:
        throw new EntityNotFoundException('ChatMessage', messageId);
      case ReplyChoiceOutcome.CLOSED:
        throw new BusinessException(
          'The chat has gone on, so the reply can no longer be changed',
          REPLY_CHOICE_CLOSED_CODE,
          HttpStatus.CONFLICT,
        );
      case ReplyChoiceOutcome.NOT_PICKABLE:
        throw new BusinessException(
          'This message is not a finished reply of a comparison',
          REPLY_NOT_PICKABLE_CODE,
          HttpStatus.CONFLICT,
        );
    }
  }
}
