import { Injectable, Logger } from '@nestjs/common';

import { ChatShareStatus } from '../../../generated/prisma';
import { ChatSharesRepository } from '../repositories/chat-shares.repository';
import { ChatShareEventsService } from './chat-share-events.service';
import { ShareAssetPublisherService } from './share-asset-publisher.service';

/**
 * Closes the public link of a chat that is being deleted.
 *
 * It runs BEFORE the thread row goes: every owner route of a share starts from the thread, so a link that
 * outlives its thread can never be closed by anybody. A failure here therefore stops the delete.
 */
@Injectable()
export class ThreadShareRevocationService {
  private readonly logger = new Logger(ThreadShareRevocationService.name);

  constructor(
    private readonly shares: ChatSharesRepository,
    private readonly shareAssets: ShareAssetPublisherService,
    private readonly events: ChatShareEventsService,
  ) {}

  async revokeForDeletedThread(threadId: string, userId: string): Promise<void> {
    const share = await this.shares.findByThreadId(threadId);
    if (share?.status !== ChatShareStatus.ACTIVE) {
      return;
    }
    const storedAssets = await this.shares.listStoredAssetFileIds(share.id);
    await this.shares.revokeForThread(threadId);
    await this.shareAssets.releaseCopies(storedAssets);
    this.logger.log(`revokeForDeletedThread: thread=${threadId} public link closed`);
    this.events.revoked({ shareId: share.id, threadId, userId }, share.visibility);
  }
}
