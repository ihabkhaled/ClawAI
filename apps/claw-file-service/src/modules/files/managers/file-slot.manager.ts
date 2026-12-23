import { randomUUID } from 'node:crypto';

import {
  ENTITLEMENTS_ADAPTER,
  type EntitlementsAdapter,
  type FeatureReleaseReason,
  fileReservationKey,
  type FileReservationKeyParts,
  runWithFileAllowance,
} from '@claw/shared-entitlements';
import { CachedSettingsReader } from '@claw/shared-settings';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ZodType } from 'zod';

import { FileSlotMiss } from '../../../common/enums/file-slot-miss.enum';
import { isScannerNeverReached } from '../../../common/utilities/security-verdict.utility';
import { fileSettingsRegistry } from '../../tunable-settings/settings/file.settings';
import { SECONDS_PER_MINUTE } from '../constants/file-slot.constants';
import { FileReplayRepository } from '../repositories/file-replay.repository';
import type { FileSlotJob, FileSlotOutcome } from '../types/file-slot.types';

/**
 * The daily FILE_TRANSFORM slot of every file this service makes from the user's own files: a conversion, an edit, a
 * link's file in another format, a packed archive. It is taken here, where the work is done, and nowhere else. One
 * reservation key is one file, so a repeated request is never made or counted twice.
 */
@Injectable()
export class FileSlotManager {
  private readonly logger = new Logger(FileSlotManager.name);

  constructor(
    private readonly replays: FileReplayRepository,
    private readonly settings: CachedSettingsReader,
    @Inject(ENTITLEMENTS_ADAPTER) private readonly entitlements: EntitlementsAdapter,
  ) {}

  /**
   * Holds one slot while `make` works, counts it only for a delivered file and gives it back otherwise. ADR-110: an
   * auth-service that cannot reserve does not stop the work, it runs uncounted. Nothing else may: a kept answer that
   * cannot be read is no reason to do finished work again.
   */
  async run<T>(job: FileSlotJob<T>): Promise<FileSlotOutcome<T>> {
    const { reservation, userId } = job;
    const requestId = reservation ? fileReservationKey(reservation) : `file:once:${randomUUID()}`;
    const held = reservation === null ? null : reservation?.holdId;
    let hasStarted = false;
    const work = async (): ReturnType<typeof this.attempt<T>> => {
      hasStarted = true;
      return this.attempt(job, requestId);
    };
    try {
      const outcome = await runWithFileAllowance({
        adapter: this.entitlements,
        userId,
        feature: 'FILE_TRANSFORM',
        requestId,
        ...(held === undefined ? {} : { heldReservationId: held }),
        work,
        onSettleError: (error, settled) => {
          const cause = error instanceof Error ? error.message : 'error';
          this.logger.error(`run: ${settled} was not recorded — ${cause}`);
        },
      });
      if (outcome.allowed) {
        return { value: outcome.value() };
      }
      if ('reservation' in outcome) {
        const { limit, reason, used, window } = outcome.reservation;
        return { planLimit: { limit, reason, used, window } };
      }
      return outcome.duplicate === 'RESERVED'
        ? { miss: FileSlotMiss.RUNNING }
        : await this.replay(job, requestId);
    } catch (error: unknown) {
      if (hasStarted) {
        throw error;
      }
      this.logger.warn('run: the allowance could not be reserved, running uncounted');
      return { value: (await work()).value() };
    }
  }

  /** How a try that did not deliver ended, when the work can say (ADR-319); a delivered or unexplained one says nothing. */
  private withFailureCode<R extends object>(
    done: R,
    releaseCode: string | undefined,
  ): R & { releaseCode?: string } {
    return releaseCode === undefined ? done : { ...done, releaseCode };
  }

  /**
   * `value()` rethrows an error that is no failure of the file, once the slot was given back with its reason: the caller
   * hung up, or our virus scanner was away.
   */
  private async attempt<T>(
    { failureCode, isDelivered, isTurnedAway, make, reservation, signal, userId }: FileSlotJob<T>,
    requestId: string,
  ): Promise<{
    verified: boolean;
    value: () => T;
    releaseReason?: FeatureReleaseReason;
    releaseCode?: string;
  }> {
    try {
      signal?.throwIfAborted();
      const value = await make();
      const verified = isDelivered(value);
      if (verified && reservation) {
        this.remember(userId, requestId, value);
      }
      const done = { verified, value: () => value };
      if (signal?.aborted === true) {
        return { ...done, releaseReason: 'CANCELLED' };
      }
      return isTurnedAway?.(value) === true
        ? { ...done, releaseReason: 'BUSY' }
        : this.withFailureCode(done, verified ? undefined : failureCode?.(value));
    } catch (error: unknown) {
      const isStopped = signal?.aborted === true;
      if (!isStopped && !isScannerNeverReached(error)) {
        throw error;
      }
      const rethrow = (): never => {
        throw error;
      };
      return {
        verified: false,
        value: rethrow,
        releaseReason: isStopped ? 'CANCELLED' : 'BUSY',
      };
    }
  }

  /** The kept answer of one slot, or null. Throws when it cannot be read: that is not "nothing". */
  kept<T>(userId: string, slot: FileReservationKeyParts, schema: ZodType<T>): Promise<T | null> {
    return this.replays.find(userId, fileReservationKey(slot), schema);
  }

  private async replay<T>(
    { answerSchema, userId }: FileSlotJob<T>,
    requestId: string,
  ): Promise<FileSlotOutcome<T>> {
    try {
      const value = await this.replays.find(userId, requestId, answerSchema);
      return value === null ? { miss: FileSlotMiss.GONE } : { value };
    } catch (error: unknown) {
      const cause = error instanceof Error ? error.name : 'error';
      this.logger.warn(`replay: the kept answer could not be read — ${cause}`);
      return { miss: FileSlotMiss.UNREAD };
    }
  }

  /** Best effort: the files are delivered either way. */
  private remember(userId: string, requestId: string, answer: unknown): void {
    const { transformReplayMinutes } = fileSettingsRegistry.settings;
    const ttlSeconds = this.settings.get(transformReplayMinutes) * SECONDS_PER_MINUTE;
    void this.replays.save(userId, requestId, answer, ttlSeconds).catch((error: unknown) => {
      const cause = error instanceof Error ? error.name : 'error';
      this.logger.warn(`remember: the answer was not kept — ${cause}`);
    });
  }
}
