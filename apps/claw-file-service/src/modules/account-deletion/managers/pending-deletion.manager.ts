import { Injectable, Logger } from '@nestjs/common';
import { accountHash } from '../../../common/utilities/account-lock.utility';
import {
  listStorageRecords,
  readStorageRecord,
  removeStorageRecord,
  writeStorageRecord,
} from '../../../common/utilities/file-storage.utility';
import { PENDING_DELETION_DIR } from '../constants/account-deletion.constants';
import {
  type UserDeletedEvent,
  userDeletedEventSchema,
} from '../schemas/user-deleted-event.schema';

/**
 * Deletions the database could not take, kept on the storage volume until it can (ADR-266). The
 * broker gives up after 3 retries and drops its dead letters after a day; this never does.
 */
@Injectable()
export class PendingDeletionManager {
  private readonly logger = new Logger(PendingDeletionManager.name);

  /** Throws when the disk cannot keep it either, so the broker still has the message. */
  keep(event: UserDeletedEvent): void {
    writeStorageRecord(PENDING_DELETION_DIR, this.nameOf(event.userId), JSON.stringify(event));
  }

  list(): UserDeletedEvent[] {
    return listStorageRecords(PENDING_DELETION_DIR).flatMap((name) => this.read(name));
  }

  forget(userId: string): void {
    removeStorageRecord(PENDING_DELETION_DIR, this.nameOf(userId));
  }

  private read(name: string): UserDeletedEvent[] {
    try {
      const raw = readStorageRecord(PENDING_DELETION_DIR, name);
      return [userDeletedEventSchema.parse(JSON.parse(raw))];
    } catch {
      this.logger.error(`read: pending deletion ${name} is unreadable and stays for a person`);
      return [];
    }
  }

  /** Named by the hash, so nothing from the event reaches a path. */
  private nameOf(userId: string): string {
    return `${accountHash(userId)}.json`;
  }
}
