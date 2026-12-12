import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { EventPattern, type FileDeletedPayload } from '@claw/shared-types';
import { PublishedArtifactsRepository } from '../../artifacts/repositories/published-artifacts.repository';
import { ChunkedUploadManager } from '../../files/managers/chunked-upload.manager';
import { FileRemovalManager } from '../../files/managers/file-removal.manager';
import { FilesRepository } from '../../files/repositories/files.repository';
import { type RemovableFile } from '../../files/types/file-removal.types';
import {
  ACCOUNT_PURGE_ACCOUNTS_PER_PASS,
  ACCOUNT_PURGE_ARTIFACT_BATCH_SIZE,
  ACCOUNT_PURGE_FILE_BATCH_SIZE,
  ACCOUNT_PURGE_INTERVAL_MS,
  ACCOUNT_PURGE_MAX_FILE_BATCHES,
  ACCOUNT_PURGE_RETRY_BASE_MS,
  ACCOUNT_PURGE_RETRY_MAX_MS,
  ACCOUNT_PURGE_SETTLE_MS,
} from '../constants/account-deletion.constants';
import { AccountExistenceClient } from '../clients/account-existence.client';
import { AccountStanding } from '../enums/account-standing.enum';
import { DeletedAccountsRepository } from '../repositories/deleted-accounts.repository';
import { type UserDeletedEvent } from '../schemas/user-deleted-event.schema';
import {
  type AccountPurgeFiles,
  type AccountPurgePass,
  type DueAccountPurge,
} from '../types/account-deletion.types';
import { PendingDeletionManager } from './pending-deletion.manager';

/**
 * Removes everything a deleted account owns (ADR-266). Every file goes through FileRemovalManager.
 * Idempotent: what is gone stays gone, and the deletion stays open until nothing is left.
 */
@Injectable()
export class AccountPurgeManager {
  private readonly logger = new Logger(AccountPurgeManager.name);
  private running = false;

  constructor(
    private readonly deletedAccounts: DeletedAccountsRepository,
    private readonly filesRepository: FilesRepository,
    private readonly fileRemovalManager: FileRemovalManager,
    private readonly chunkedUploadManager: ChunkedUploadManager,
    private readonly artifacts: PublishedArtifactsRepository,
    private readonly rabbitMQService: RabbitMQService,
    private readonly existence: AccountExistenceClient,
    private readonly pending: PendingDeletionManager,
  ) {}

  @Interval(ACCOUNT_PURGE_INTERVAL_MS)
  async scheduledRun(): Promise<void> {
    await this.runDue();
  }

  /** One bounded, single-flight pass over the deletions that are due. Never throws. */
  async runDue(now: Date = new Date()): Promise<void> {
    if (this.running) {
      return;
    }
    this.running = true;
    try {
      await this.recordPending();
      const due = await this.deletedAccounts.findDue(now, ACCOUNT_PURGE_ACCOUNTS_PER_PASS);
      for (const account of due) {
        await this.purgeOne(account, now);
      }
    } catch (error: unknown) {
      const name = error instanceof Error ? error.name : 'unknown';
      this.logger.error(`runDue: failed (${name}), the next pass tries again`);
    } finally {
      this.running = false;
    }
  }

  /** Deletions kept on disk while the database refused them. One that still fails waits. */
  private async recordPending(): Promise<void> {
    for (const event of this.listPending()) {
      try {
        await this.deletedAccounts.record(event);
        this.pending.forget(event.userId);
      } catch (error: unknown) {
        const name = error instanceof Error ? error.name : 'unknown';
        this.logger.warn(`recordPending: event=${event.eventId} still not recorded (${name})`);
      }
    }
  }

  /** A folder that cannot be listed must not stop the deletions already recorded. */
  private listPending(): UserDeletedEvent[] {
    try {
      return this.pending.list();
    } catch {
      this.logger.error('listPending: the pending deletions cannot be listed');
      return [];
    }
  }

  /** Nothing is removed until auth-service confirms the account is gone. */
  private async purgeOne(account: DueAccountPurge, now: Date): Promise<void> {
    let pass: AccountPurgePass;
    try {
      const standing = await this.existence.standing(account.userId);
      if (standing === AccountStanding.EXISTS) {
        this.logger.error(`purgeOne: event=${account.eventId} account still exists, discarded`);
        await this.deletedAccounts.discard(account.accountHash);
        return;
      }
      pass =
        standing === AccountStanding.GONE
          ? await this.removeOwned(account.userId)
          : { removed: 0, failed: 1, remaining: 1 };
    } catch (error: unknown) {
      const name = error instanceof Error ? error.name : 'unknown';
      this.logger.error(`purgeOne: event=${account.eventId} stopped (${name})`);
      pass = { removed: 0, failed: 1, remaining: 1 };
    }
    this.logger.log(
      `purgeOne: event=${account.eventId} removed=${String(pass.removed)} failed=${String(pass.failed)} remaining=${String(pass.remaining)}`,
    );
    await this.settle(account, pass, now);
  }

  /** The admin settings history first, then public pages, then half-finished uploads, then files. */
  private async removeOwned(userId: string): Promise<AccountPurgePass> {
    await this.deletedAccounts.anonymiseSettingsActor(userId);
    const pages = await this.artifacts.deleteByUser(userId, ACCOUNT_PURGE_ARTIFACT_BATCH_SIZE);
    const uploads = this.chunkedUploadManager.removeAllForOwner(userId);
    const files = await this.removeFiles(userId);
    const morePages = pages === ACCOUNT_PURGE_ARTIFACT_BATCH_SIZE ? 1 : 0;
    return {
      removed: pages + uploads.removed + files.removed,
      failed: uploads.failed + files.failed,
      remaining: (await this.filesRepository.countByOwner(userId)) + morePages,
    };
  }

  /** Bounded batches by id, so one file that cannot be removed does not hide the ones after it. */
  private async removeFiles(userId: string): Promise<AccountPurgeFiles> {
    const outcome = { removed: 0, failed: 0 };
    let afterId = '';
    for (let batch = 0; batch < ACCOUNT_PURGE_MAX_FILE_BATCHES; batch += 1) {
      const files = await this.filesRepository.findRemovableByUser(
        userId,
        afterId,
        ACCOUNT_PURGE_FILE_BATCH_SIZE,
      );
      for (const file of files) {
        afterId = file.id;
        try {
          await this.fileRemovalManager.removeTree(file, (removed) => {
            outcome.removed += 1;
            this.publishDeleted(removed);
          });
        } catch {
          outcome.failed += 1;
          this.logger.warn(`removeFiles: fileId=${file.id} not removed, will retry`);
        }
      }
      if (files.length < ACCOUNT_PURGE_FILE_BATCH_SIZE) {
        break;
      }
    }
    return outcome;
  }

  private async settle(account: DueAccountPurge, pass: AccountPurgePass, now: Date): Promise<void> {
    if (pass.failed > 0) {
      const wait = Math.min(
        ACCOUNT_PURGE_RETRY_BASE_MS * 2 ** account.attempts,
        ACCOUNT_PURGE_RETRY_MAX_MS,
      );
      await this.deletedAccounts.reschedule(
        account.accountHash,
        new Date(now.getTime() + wait),
        account.attempts + 1,
      );
      return;
    }
    if (pass.remaining > 0) {
      await this.deletedAccounts.reschedule(account.accountHash, now, account.attempts);
      return;
    }
    const settledAt = new Date(account.createdAt.getTime() + ACCOUNT_PURGE_SETTLE_MS);
    if (now < settledAt) {
      await this.deletedAccounts.reschedule(account.accountHash, settledAt, account.attempts);
      return;
    }
    await this.deletedAccounts.complete(account.accountHash, now);
  }

  private publishDeleted(file: RemovableFile): void {
    const payload: FileDeletedPayload = {
      fileId: file.id,
      userId: file.userId,
      filename: file.filename,
      deletedBy: file.userId,
      reason: 'USER',
      timestamp: new Date().toISOString(),
    };
    void this.rabbitMQService.publish(EventPattern.FILE_DELETED, payload);
  }
}
