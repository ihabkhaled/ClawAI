import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  MessageBatchCounts,
  ShareBatch,
  ShareDeletionCounts,
} from '../types/account-deletion.types';

/**
 * Every statement here is scoped by the id of the deleted user, directly or through the thread or
 * share that user owns. Each method removes at most one bounded batch and returns how many rows it
 * removed, so a second run finds nothing and a failed run is finished by the next delivery. Children
 * go before parents; nothing is kept and nothing is soft-deleted.
 */
@Injectable()
export class AccountDeletionRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The next shares the user published, with the file-service copies their messages carry. */
  async findShareBatch(userId: string, limit: number): Promise<ShareBatch> {
    const shares = await this.prisma.chatShare.findMany({
      where: { ownerUserId: userId },
      select: { id: true },
      orderBy: { id: 'asc' },
      take: limit,
    });
    const shareIds = shares.map((share) => share.id);
    if (shareIds.length === 0) return { shareIds, storedFileIds: [] };
    const assets = await this.prisma.chatShareMessageAsset.findMany({
      where: { message: { chatShareId: { in: shareIds } } },
      select: { storedFileId: true },
    });
    return { shareIds, storedFileIds: assets.map((asset) => asset.storedFileId) };
  }

  /** Removes the shares, their published messages and their image rows. The public page is gone. */
  async deleteShares(userId: string, shareIds: string[]): Promise<ShareDeletionCounts> {
    if (shareIds.length === 0) return { shares: 0, messages: 0, assets: 0 };
    const assets = await this.prisma.chatShareMessageAsset.deleteMany({
      where: { message: { chatShareId: { in: shareIds }, share: { ownerUserId: userId } } },
    });
    const messages = await this.prisma.chatShareMessage.deleteMany({
      where: { chatShareId: { in: shareIds }, share: { ownerUserId: userId } },
    });
    const shares = await this.prisma.chatShare.deleteMany({
      where: { id: { in: shareIds }, ownerUserId: userId },
    });
    return { shares: shares.count, messages: messages.count, assets: assets.count };
  }

  async findThreadIds(userId: string, limit: number): Promise<string[]> {
    const threads = await this.prisma.chatThread.findMany({
      where: { userId },
      select: { id: true },
      orderBy: { id: 'asc' },
      take: limit,
    });
    return threads.map((thread) => thread.id);
  }

  /**
   * Removes one page of the messages of these threads, with their attachments, delivery records,
   * context receipts and billing slots. Returns all zeros when the threads hold no message.
   */
  async deleteMessageBatch(
    userId: string,
    threadIds: string[],
    limit: number,
  ): Promise<MessageBatchCounts> {
    const empty: MessageBatchCounts = {
      messages: 0,
      attachments: 0,
      deliveryRecords: 0,
      receipts: 0,
      turnCharges: 0,
    };
    if (threadIds.length === 0) return empty;
    const page = await this.prisma.chatMessage.findMany({
      where: { threadId: { in: threadIds }, thread: { userId } },
      select: { id: true },
      orderBy: { id: 'asc' },
      take: limit,
    });
    const messageIds = page.map((message) => message.id);
    if (messageIds.length === 0) return empty;

    const attachments = await this.prisma.messageAttachment.deleteMany({
      where: { messageId: { in: messageIds }, message: { thread: { userId } } },
    });
    const deliveryRecords = await this.prisma.fileDeliveryRecord.deleteMany({
      where: { messageId: { in: messageIds }, message: { thread: { userId } } },
    });
    const receipts = await this.prisma.chatMessageContextReceipt.deleteMany({
      where: { messageId: { in: messageIds }, userId },
    });
    // A turn key is `<user message id>:<timestamp>`; these rows name a message and nothing else.
    const turnCharges = await this.prisma.turnCharge.deleteMany({
      where: { OR: messageIds.map((id) => ({ turnKey: { startsWith: `${id}:` } })) },
    });
    const messages = await this.prisma.chatMessage.deleteMany({
      where: { id: { in: messageIds }, thread: { userId } },
    });
    return {
      messages: messages.count,
      attachments: attachments.count,
      deliveryRecords: deliveryRecords.count,
      receipts: receipts.count,
      turnCharges: turnCharges.count,
    };
  }

  /** Removes the threads themselves, after their messages are gone. Returns the threads removed. */
  async deleteThreads(userId: string, threadIds: string[]): Promise<number> {
    if (threadIds.length === 0) return 0;
    await this.prisma.backgroundRun.deleteMany({
      where: { threadId: { in: threadIds }, thread: { userId } },
    });
    await this.prisma.chatMessageContextReceipt.deleteMany({
      where: { threadId: { in: threadIds }, userId },
    });
    await this.prisma.fileDeliveryRecord.deleteMany({
      where: { threadId: { in: threadIds }, userId },
    });
    const threads = await this.prisma.chatThread.deleteMany({
      where: { id: { in: threadIds }, userId },
    });
    return threads.count;
  }

  /** Context receipts the user still owns after their threads went (they have no thread foreign key). */
  async deleteReceiptBatch(userId: string, limit: number): Promise<number> {
    const rows = await this.prisma.chatMessageContextReceipt.findMany({
      where: { userId },
      select: { id: true },
      orderBy: { id: 'asc' },
      take: limit,
    });
    if (rows.length === 0) return 0;
    const result = await this.prisma.chatMessageContextReceipt.deleteMany({
      where: { id: { in: rows.map((row) => row.id) }, userId },
    });
    return result.count;
  }

  /** File delivery records the user still owns after their messages went. */
  async deleteDeliveryRecordBatch(userId: string, limit: number): Promise<number> {
    const rows = await this.prisma.fileDeliveryRecord.findMany({
      where: { userId },
      select: { id: true },
      orderBy: { id: 'asc' },
      take: limit,
    });
    if (rows.length === 0) return 0;
    const result = await this.prisma.fileDeliveryRecord.deleteMany({
      where: { id: { in: rows.map((row) => row.id) }, userId },
    });
    return result.count;
  }

  async deletePromptTemplateBatch(userId: string, limit: number): Promise<number> {
    const rows = await this.prisma.promptTemplate.findMany({
      where: { userId },
      select: { id: true },
      orderBy: { id: 'asc' },
      take: limit,
    });
    if (rows.length === 0) return 0;
    const result = await this.prisma.promptTemplate.deleteMany({
      where: { id: { in: rows.map((row) => row.id) }, userId },
    });
    return result.count;
  }

  /**
   * An admin who edited a setting: the registry keeps the change and forgets the account (the same end state as
   * auth's ON DELETE SET NULL). The history stays append-only otherwise: only the actor column is written.
   * Returns the rows touched; a second run finds none.
   */
  async forgetSettingsActor(userId: string): Promise<number> {
    const history = await this.prisma.tunableSettingHistory.updateMany({
      where: { actorUserId: userId },
      data: { actorUserId: null },
    });
    const settings = await this.prisma.tunableSetting.updateMany({
      where: { updatedByUserId: userId },
      data: { updatedByUserId: null },
    });
    return history.count + settings.count;
  }

  /** The daily counters: at most two rows per day the user ever chatted, so one statement is bounded. */
  async deleteDailyUsage(userId: string): Promise<number> {
    const result = await this.prisma.chatDailyUsage.deleteMany({ where: { userId } });
    return result.count;
  }
}
