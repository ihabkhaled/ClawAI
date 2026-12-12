import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { FilesRepository } from '../../files/repositories/files.repository';
import { accountHash } from '../../../common/utilities/account-lock.utility';
import { AccountExistenceClient } from '../clients/account-existence.client';
import {
  ORPHAN_OWNER_EVENT_ID_PREFIX,
  ORPHAN_OWNER_SWEEP_INTERVAL_MS,
  ORPHAN_OWNER_SWEEP_OWNERS_PER_PASS,
} from '../constants/account-deletion.constants';
import { AccountStanding } from '../enums/account-standing.enum';
import { DeletedAccountsRepository } from '../repositories/deleted-accounts.repository';
import { AccountPurgeManager } from './account-purge.manager';

/**
 * Finds files whose owner no longer exists and hands the owner to the ordinary account purge
 * (ADR-266). The purge only runs on a `user.deleted` event, so a deletion published before it
 * existed, or an event that was lost, left the files for ever (production: one PDF of an account
 * that is not in auth-service).
 *
 * Safe by construction: this only RECORDS a deletion. The purge asks auth-service again before it
 * removes anything, and does nothing unless auth answers 404 `ENTITY_NOT_FOUND`; an answer that is
 * missing or unclear is skipped. Bounded: a fixed number of owners per pass, walking all owners in
 * id order over passes. One replica (like the other sweepers here), single-flight.
 */
@Injectable()
export class OrphanOwnerSweeperManager {
  private readonly logger = new Logger(OrphanOwnerSweeperManager.name);
  private running = false;
  private cursor = '';

  constructor(
    private readonly filesRepository: FilesRepository,
    private readonly existence: AccountExistenceClient,
    private readonly deletedAccounts: DeletedAccountsRepository,
    private readonly purge: AccountPurgeManager,
  ) {}

  @Interval(ORPHAN_OWNER_SWEEP_INTERVAL_MS)
  async scheduledRun(): Promise<void> {
    await this.sweep();
  }

  /** One pass. Never throws; returns how many owners were handed to the purge. */
  async sweep(now: Date = new Date()): Promise<number> {
    if (this.running) {
      return 0;
    }
    this.running = true;
    try {
      const owners = await this.filesRepository.findOwnerIdsAfter(
        this.cursor,
        ORPHAN_OWNER_SWEEP_OWNERS_PER_PASS,
      );
      // The end of the list: start again from the first owner on the next pass.
      this.cursor = owners.length < ORPHAN_OWNER_SWEEP_OWNERS_PER_PASS ? '' : (owners.at(-1) ?? '');
      let handed = 0;
      for (const userId of owners) {
        if (await this.handIfGone(userId, now)) {
          handed += 1;
        }
      }
      if (handed > 0) {
        this.logger.warn(`sweep: ${String(handed)} owner(s) are gone from auth, purge started`);
        void this.purge.runDue(now);
      }
      return handed;
    } catch (error: unknown) {
      const name = error instanceof Error ? error.name : 'unknown';
      this.logger.error(`sweep: failed (${name}), the next pass tries again`);
      return 0;
    } finally {
      this.running = false;
    }
  }

  private async handIfGone(userId: string, now: Date): Promise<boolean> {
    if ((await this.existence.standing(userId)) !== AccountStanding.GONE) {
      return false;
    }
    // Round 1 also reopens a deletion that was completed while files were still there.
    return this.deletedAccounts.record({
      eventId: `${ORPHAN_OWNER_EVENT_ID_PREFIX}${accountHash(userId).slice(0, 32)}`,
      userId,
      deletedAt: now.toISOString(),
      round: 1,
    });
  }
}
