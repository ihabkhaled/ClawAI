import { HttpStatus, Injectable } from '@nestjs/common';

import { BusinessException, EntityNotFoundException } from '../../../common/errors';
import { ChatMessagesRepository } from '../../chat-messages/repositories/chat-messages.repository';
import { ChatThreadsRepository } from '../../chat-threads/repositories/chat-threads.repository';
import { FileLibraryManager } from '../managers/file-library.manager';
import type { FileDeleteCard } from '../types/file-library.types';
import { deleteCardOf, deleteOf } from '../utilities/file-turn-state.utility';

/** The click on a delete card. The answer already given is returned, so a second click changes nothing. */
@Injectable()
export class FileDeleteAnswerService {
  constructor(
    private readonly messages: ChatMessagesRepository,
    private readonly threads: ChatThreadsRepository,
    private readonly library: FileLibraryManager,
  ) {}

  async answer(userId: string, messageId: string, confirm: boolean): Promise<FileDeleteCard> {
    const message = await this.messages.findById(messageId);
    const thread = message === null ? null : await this.threads.findById(message.threadId);
    // Someone else's message is not told apart from one that does not exist.
    if (message === null || thread?.userId !== userId) {
      throw new EntityNotFoundException('ChatMessage', messageId);
    }
    const open = deleteOf(message);
    if (open !== null) {
      return (await this.library.answerDelete(userId, open, confirm, 'en')).card;
    }
    const card = deleteCardOf(message);
    if (card === null) {
      throw new BusinessException(
        'This message has no delete request',
        'FILE_DELETE_NOT_FOUND',
        HttpStatus.CONFLICT,
      );
    }
    return card;
  }
}
