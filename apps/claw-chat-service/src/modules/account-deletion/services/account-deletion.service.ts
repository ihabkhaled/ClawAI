import { Injectable, Logger } from '@nestjs/common';

import { ShareAssetAdapter } from '../../chat-shares/adapters/share-asset.adapter';
import {
  ACCOUNT_DELETION_COPY_CONCURRENCY,
  ACCOUNT_DELETION_MAX_ITERATIONS,
  ACCOUNT_DELETION_MESSAGE_BATCH,
  ACCOUNT_DELETION_ROW_BATCH,
  ACCOUNT_DELETION_THREAD_BATCH,
} from '../constants/account-deletion.constants';
import { AccountDeletionCacheStore } from '../repositories/account-deletion-cache.store';
import { AccountDeletionRepository } from '../repositories/account-deletion.repository';
import { userDeletedEventSchema } from '../schemas/user-deleted-event.schema';
import type { AccountDeletionCounts } from '../types/account-deletion.types';

@Injectable()
export class AccountDeletionService {
  private readonly logger = new Logger(AccountDeletionService.name);

  constructor(
    private readonly repository: AccountDeletionRepository,
    private readonly cache: AccountDeletionCacheStore,
    private readonly shareAssets: ShareAssetAdapter,
  ) {}

  /**
   * Removes everything chat holds for the deleted user. Safe to run again with the same event: a
   * second run finds no row and ends. Any failure throws, so the broker retries and the next
   * delivery finishes what is left. The log carries the event id and counts, never the account id.
   */
  async handle(rawEvent: unknown): Promise<void> {
    const parsed = userDeletedEventSchema.safeParse(rawEvent);
    if (!parsed.success) throw new Error('Invalid user deletion event');
    const { userId, eventId, round } = parsed.data;
    const counts = this.emptyCounts();

    await this.purgeShares(userId, counts);
    await this.purgeThreads(userId, counts);
    counts.receipts += await this.drain(() =>
      this.repository.deleteReceiptBatch(userId, ACCOUNT_DELETION_ROW_BATCH),
    );
    counts.deliveryRecords += await this.drain(() =>
      this.repository.deleteDeliveryRecordBatch(userId, ACCOUNT_DELETION_ROW_BATCH),
    );
    counts.promptTemplates += await this.drain(() =>
      this.repository.deletePromptTemplateBatch(userId, ACCOUNT_DELETION_ROW_BATCH),
    );
    counts.dailyUsage += await this.repository.deleteDailyUsage(userId);
    counts.settingsActors += await this.repository.forgetSettingsActor(userId);
    counts.cacheKeys += await this.cache.deleteUserKeys(userId);

    this.logger.log(
      `handle: event=${eventId} round=${String(round ?? 0)} ${Object.entries(counts)
        .map(([name, count]) => `${name}=${String(count)}`)
        .join(' ')}`,
    );
  }

  /** The public pages go first; their file-service copies are asked to delete best effort. */
  private async purgeShares(userId: string, counts: AccountDeletionCounts): Promise<void> {
    for (let round = 0; ; round += 1) {
      this.assertWithinCap(round);
      const batch = await this.repository.findShareBatch(userId, ACCOUNT_DELETION_ROW_BATCH);
      if (batch.shareIds.length === 0) return;
      await this.releaseCopies(batch.storedFileIds);
      const removed = await this.repository.deleteShares(userId, batch.shareIds);
      counts.shares += removed.shares;
      counts.shareMessages += removed.messages;
      counts.shareAssets += removed.assets;
    }
  }

  /** Copies are also owned by the user in file-service, which removes them on the same event. */
  private async releaseCopies(storedFileIds: string[]): Promise<void> {
    for (let start = 0; start < storedFileIds.length; start += ACCOUNT_DELETION_COPY_CONCURRENCY) {
      await Promise.all(
        storedFileIds
          .slice(start, start + ACCOUNT_DELETION_COPY_CONCURRENCY)
          .map((storedFileId) => this.shareAssets.deleteCopy(storedFileId)),
      );
    }
  }

  private async purgeThreads(userId: string, counts: AccountDeletionCounts): Promise<void> {
    for (let round = 0; ; round += 1) {
      this.assertWithinCap(round);
      const threadIds = await this.repository.findThreadIds(userId, ACCOUNT_DELETION_THREAD_BATCH);
      if (threadIds.length === 0) return;
      await this.purgeMessages(userId, threadIds, counts);
      // Before the rows go: if Redis fails the threads are still listed and the retry comes back here.
      counts.cacheKeys += await this.cache.deleteThreadKeys(threadIds);
      counts.threads += await this.repository.deleteThreads(userId, threadIds);
    }
  }

  private async purgeMessages(
    userId: string,
    threadIds: string[],
    counts: AccountDeletionCounts,
  ): Promise<void> {
    for (let round = 0; ; round += 1) {
      this.assertWithinCap(round);
      const removed = await this.repository.deleteMessageBatch(
        userId,
        threadIds,
        ACCOUNT_DELETION_MESSAGE_BATCH,
      );
      if (removed.messages === 0) return;
      counts.messages += removed.messages;
      counts.attachments += removed.attachments;
      counts.deliveryRecords += removed.deliveryRecords;
      counts.receipts += removed.receipts;
      counts.turnCharges += removed.turnCharges;
    }
  }

  private async drain(step: () => Promise<number>): Promise<number> {
    let total = 0;
    for (let round = 0; ; round += 1) {
      this.assertWithinCap(round);
      const removed = await step();
      if (removed === 0) return total;
      total += removed;
    }
  }

  private assertWithinCap(round: number): void {
    if (round >= ACCOUNT_DELETION_MAX_ITERATIONS) {
      throw new Error('Account deletion batch cap reached');
    }
  }

  private emptyCounts(): AccountDeletionCounts {
    return {
      shares: 0,
      shareMessages: 0,
      shareAssets: 0,
      threads: 0,
      messages: 0,
      attachments: 0,
      deliveryRecords: 0,
      receipts: 0,
      turnCharges: 0,
      promptTemplates: 0,
      dailyUsage: 0,
      settingsActors: 0,
      cacheKeys: 0,
    };
  }
}
