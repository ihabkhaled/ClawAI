import { and, or } from '@prisma/orm-postgres/orm-client';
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
    const shares = await this.prisma.orm.public.ChatShare.where({ ownerUserId: userId })
      .select('id')
      .orderBy((share) => share.id.asc())
      .limit(limit)
      .all();
    const shareIds = shares.map((share) => share.id);
    if (shareIds.length === 0) return { shareIds, storedFileIds: [] };
    const assets = await this.prisma.orm.public.ChatShareMessageAsset.where((asset) =>
      asset.message.some((message) => message.chatShareId.in(shareIds)),
    )
      .select('storedFileId')
      .all();
    return { shareIds, storedFileIds: assets.map((asset) => asset.storedFileId) };
  }

  /** Removes the shares, their published messages and their image rows. The public page is gone. */
  async deleteShares(userId: string, shareIds: string[]): Promise<ShareDeletionCounts> {
    if (shareIds.length === 0) return { shares: 0, messages: 0, assets: 0 };
    const assets = await this.prisma.orm.public.ChatShareMessageAsset.where((asset) =>
      asset.message.some((message) =>
        and(message.chatShareId.in(shareIds), message.share.some({ ownerUserId: userId })),
      ),
    ).deleteAndCount();
    const messages = await this.prisma.orm.public.ChatShareMessage.where((message) =>
      and(message.chatShareId.in(shareIds), message.share.some({ ownerUserId: userId })),
    ).deleteAndCount();
    const shares = await this.prisma.orm.public.ChatShare.where({ ownerUserId: userId })
      .where((share) => share.id.in(shareIds))
      .deleteAndCount();
    return { shares: shares, messages: messages, assets: assets };
  }

  async findThreadIds(userId: string, limit: number): Promise<string[]> {
    const threads = await this.prisma.orm.public.ChatThread.where({ userId })
      .select('id')
      .orderBy((thread) => thread.id.asc())
      .limit(limit)
      .all();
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
    const page = await this.prisma.orm.public.ChatMessage.where((message) =>
      and(message.threadId.in(threadIds), message.thread.some({ userId })),
    )
      .select('id')
      .orderBy((message) => message.id.asc())
      .limit(limit)
      .all();
    const messageIds = page.map((message) => message.id);
    if (messageIds.length === 0) return empty;

    const attachments = await this.prisma.orm.public.MessageAttachment.where((attachment) =>
      and(
        attachment.messageId.in(messageIds),
        attachment.message.some((message) => message.thread.some({ userId })),
      ),
    ).deleteAndCount();
    const deliveryRecords = await this.prisma.orm.public.FileDeliveryRecord.where((record) =>
      and(
        record.messageId.in(messageIds),
        record.message.some((message) => message.thread.some({ userId })),
      ),
    ).deleteAndCount();
    const receipts = await this.prisma.orm.public.ChatMessageContextReceipt.where({ userId })
      .where((receipt) => receipt.messageId.in(messageIds))
      .deleteAndCount();
    // A turn key is `<user message id>:<timestamp>`; these rows name a message and nothing else.
    const turnCharges = await this.prisma.orm.public.TurnCharge.where((charge) =>
      or(...messageIds.map((id) => charge.turnKey.like(`${id}:%`))),
    ).deleteAndCount();
    const messages = await this.prisma.orm.public.ChatMessage.where((message) =>
      and(message.id.in(messageIds), message.thread.some({ userId })),
    ).deleteAndCount();
    return {
      messages: messages,
      attachments: attachments,
      deliveryRecords: deliveryRecords,
      receipts: receipts,
      turnCharges: turnCharges,
    };
  }

  /** Removes the threads themselves, after their messages are gone. Returns the threads removed. */
  async deleteThreads(userId: string, threadIds: string[]): Promise<number> {
    if (threadIds.length === 0) return 0;
    await this.prisma.orm.public.BackgroundRun.where((run) =>
      and(run.threadId.in(threadIds), run.thread.some({ userId })),
    ).deleteAndCount();
    await this.prisma.orm.public.ChatMessageContextReceipt.where({ userId })
      .where((receipt) => receipt.threadId.in(threadIds))
      .deleteAndCount();
    await this.prisma.orm.public.FileDeliveryRecord.where({ userId })
      .where((record) => record.threadId.in(threadIds))
      .deleteAndCount();
    const threads = await this.prisma.orm.public.ChatThread.where({ userId })
      .where((thread) => thread.id.in(threadIds))
      .deleteAndCount();
    return threads;
  }

  /** Context receipts the user still owns after their threads went (they have no thread foreign key). */
  async deleteReceiptBatch(userId: string, limit: number): Promise<number> {
    const rows = await this.prisma.orm.public.ChatMessageContextReceipt.where({ userId })
      .select('id')
      .orderBy((receipt) => receipt.id.asc())
      .limit(limit)
      .all();
    if (rows.length === 0) return 0;
    const result = await this.prisma.orm.public.ChatMessageContextReceipt.where({ userId })
      .where((receipt) => receipt.id.in(rows.map((row) => row.id)))
      .deleteAndCount();
    return result;
  }

  /** File delivery records the user still owns after their messages went. */
  async deleteDeliveryRecordBatch(userId: string, limit: number): Promise<number> {
    const rows = await this.prisma.orm.public.FileDeliveryRecord.where({ userId })
      .select('id')
      .orderBy((record) => record.id.asc())
      .limit(limit)
      .all();
    if (rows.length === 0) return 0;
    const result = await this.prisma.orm.public.FileDeliveryRecord.where({ userId })
      .where((record) => record.id.in(rows.map((row) => row.id)))
      .deleteAndCount();
    return result;
  }

  async deletePromptTemplateBatch(userId: string, limit: number): Promise<number> {
    const rows = await this.prisma.orm.public.PromptTemplate.where({ userId })
      .select('id')
      .orderBy((template) => template.id.asc())
      .limit(limit)
      .all();
    if (rows.length === 0) return 0;
    const result = await this.prisma.orm.public.PromptTemplate.where({ userId })
      .where((template) => template.id.in(rows.map((row) => row.id)))
      .deleteAndCount();
    return result;
  }

  /**
   * An admin who edited a setting: the registry keeps the change and forgets the account (the same end state as
   * auth's ON DELETE SET NULL). The history stays append-only otherwise: only the actor column is written.
   * Returns the rows touched; a second run finds none.
   */
  async forgetSettingsActor(userId: string): Promise<number> {
    const history = await this.prisma.orm.public.TunableSettingHistory.where({
      actorUserId: userId,
    }).updateAndCount({ actorUserId: null });
    const settings = await this.prisma.orm.public.TunableSetting.where({
      updatedByUserId: userId,
    }).updateAndCount({ updatedByUserId: null });
    return history + settings;
  }

  /** The daily counters: at most two rows per day the user ever chatted, so one statement is bounded. */
  async deleteDailyUsage(userId: string): Promise<number> {
    const result = await this.prisma.orm.public.ChatDailyUsage.where({ userId }).deleteAndCount();
    return result;
  }
}
