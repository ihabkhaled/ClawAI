import { Injectable, Logger } from '@nestjs/common';
import { HighlightErrorCode } from '@claw/shared-types';

import { HighlightTokenHoldState } from '../../../../generated/prisma';
import { HighlightTokenReserveKind } from '../../contracts/enums/highlight-token-reserve-kind.enum';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightTokenMeterPort } from '../../contracts/ports/highlight-token-meter.port';
import type {
  HighlightTokenHold,
  HighlightTokenReservation,
  HighlightTokenReserveInput,
  HighlightTokenUsage,
} from '../../contracts/types/highlight-token.types';
import { highlightTokenHoldFits } from '../../contracts/utilities/highlight-token-room.utility';
import { HIGHLIGHT_STOPPED_JOB_STATUSES } from '../../billing/constants/highlight-spend-status.constants';
import { HighlightTokenQuotaClient } from '../clients/highlight-token-quota.client';
import {
  HIGHLIGHT_TOKEN_HOLD_KEEP_MS,
  HIGHLIGHT_TOKEN_HOLD_STALE_MS,
  HIGHLIGHT_TOKEN_SWEEP_BATCH,
  HIGHLIGHT_TOKEN_SWEEP_MIN_AGE_MS,
} from '../constants/highlight-token-meter.constants';
import { HighlightTokenHoldRepository } from '../repositories/highlight-token-hold.repository';
import type { HighlightTokenHoldRow } from '../types/highlight-token-meter.types';
import { highlightTokenErrorName } from '../utilities/highlight-token-error.utility';

/**
 * The user's daily token allowance for one picked call (ADR-257): hold before the call, settle with
 * the real usage, give back on an unusable reply. The counter is auth-service's quota window (the
 * same one chat records on); this manager only keeps a row per attempt so a replay, a crash or a
 * deleted job never holds or counts twice. A hold is one atomic day check at auth; the week and
 * month windows are read first, as chat reads them.
 *
 * Auth's hold, settle and release carry no idempotency key, so the row is written BEFORE each call
 * and only the holder that wins the transition calls auth. A call whose answer is lost is therefore
 * made at most once: the worst case is an estimate that stays counted until the window resets,
 * never a second count and never a free call.
 */
@Injectable()
export class HighlightTokenMeterManager implements HighlightTokenMeterPort {
  private readonly logger = new Logger(HighlightTokenMeterManager.name);

  constructor(
    private readonly holds: HighlightTokenHoldRepository,
    private readonly quota: HighlightTokenQuotaClient,
  ) {}

  /** Takes the hold. A busy attempt (another holder is making the same call) throws INVALID_STATE, retried. */
  async reserve(input: HighlightTokenReserveInput): Promise<HighlightTokenReservation> {
    const generation = await this.holds.jobGeneration(input.jobId);
    if (generation === null) return { kind: HighlightTokenReserveKind.UNAVAILABLE };
    const row = await this.openRow(input, generation);
    if (row === null) return { kind: HighlightTokenReserveKind.UNAVAILABLE };
    const unavailable = { kind: HighlightTokenReserveKind.UNAVAILABLE } as const;
    try {
      const windows = await this.quota.windows(input.userId);
      if (!highlightTokenHoldFits(windows, input.estimatedTokens)) {
        await this.holds.claimRelease(row.id);
        return { kind: HighlightTokenReserveKind.EMPTY };
      }
    } catch (error: unknown) {
      this.logger.warn(
        `token windows unreadable jobId=${input.jobId} ${highlightTokenErrorName(error)}`,
      );
      await this.holds.claimRelease(row.id);
      return unavailable;
    }
    return this.askAuth(input, row.id);
  }

  /** Records what the call used and replaces the hold by it. A hold already closed does nothing. */
  async settle(hold: HighlightTokenHold, usage: HighlightTokenUsage): Promise<void> {
    if (!(await this.holds.claimSettling(hold.id, usage.inputTokens, usage.outputTokens))) return;
    try {
      await this.quota.finalize(hold.userId, hold.heldTokens, usage);
    } catch (error: unknown) {
      // Not repeated: whether auth recorded it is unknown, and a second record would count twice.
      this.logger.error(
        `token usage not confirmed holdId=${hold.id} ${highlightTokenErrorName(error)}`,
      );
    }
    await this.holds.markSettled(hold.id);
  }

  /** Gives the hold back: the call produced nothing the user may be charged for. Repeatable. */
  async release(hold: HighlightTokenHold): Promise<void> {
    const was = await this.holds.claimRelease(hold.id);
    if (was === HighlightTokenHoldState.OPEN) await this.giveBack(hold.userId, hold.heldTokens);
  }

  /** The job was deleted: every hold it still has goes back. Returns how many. */
  async releaseForJob(jobId: string): Promise<number> {
    let released = 0;
    for (const row of await this.holds.findOpenForJob(jobId)) {
      await this.release({ id: row.id, userId: row.userId, heldTokens: row.heldTokens ?? 0 });
      released += 1;
    }
    return released;
  }

  /**
   * The sweep: holds whose holder is gone (older than the longest call, or the job was deleted or
   * stopped) are settled from the call's stored record when there is one and given back when not.
   */
  async sweep(now: Date = new Date()): Promise<number> {
    const young = new Date(now.getTime() - HIGHLIGHT_TOKEN_SWEEP_MIN_AGE_MS);
    const stale = new Date(now.getTime() - HIGHLIGHT_TOKEN_HOLD_STALE_MS);
    const candidates = await this.holds.findUnended(young, HIGHLIGHT_TOKEN_SWEEP_BATCH);
    const jobs = await this.holds.liveJobs([...new Set(candidates.map((row) => row.jobId))]);
    let recovered = 0;
    for (const row of candidates) {
      const job = jobs.get(row.jobId);
      const gone =
        job === undefined ||
        HIGHLIGHT_STOPPED_JOB_STATUSES.some((status) => status === job.status) ||
        row.createdAt < stale;
      if (!gone) continue;
      await this.recover(row);
      recovered += 1;
    }
    await this.holds.pruneEnded(new Date(now.getTime() - HIGHLIGHT_TOKEN_HOLD_KEEP_MS));
    return recovered;
  }

  /** The row of this attempt, new or reopened, or null when it cannot be taken. */
  private async openRow(
    input: HighlightTokenReserveInput,
    generation: number,
  ): Promise<{ id: string } | null> {
    const existing = await this.holds.findByKey(input.holdKey);
    if (existing === null) return this.create(input, generation);
    const current = await this.endedOrBusy(existing, generation);
    if (current.state !== HighlightTokenHoldState.RELEASED) return null;
    const fields = { generation, estimatedTokens: input.estimatedTokens };
    return (await this.holds.reopen(current.id, fields)) ? { id: current.id } : null;
  }

  /** The row as it is once its previous holder is over, or INVALID_STATE while that holder is alive. */
  private async endedOrBusy(
    row: HighlightTokenHoldRow,
    generation: number,
  ): Promise<HighlightTokenHoldRow> {
    const unended: readonly HighlightTokenHoldState[] = [
      HighlightTokenHoldState.PENDING,
      HighlightTokenHoldState.OPEN,
      HighlightTokenHoldState.SETTLING,
    ];
    if (!unended.includes(row.state)) return row;
    const aged = Date.now() - row.createdAt.getTime() > HIGHLIGHT_TOKEN_HOLD_STALE_MS;
    if (row.generation === generation && !aged) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
    }
    await this.recover(row);
    return (await this.holds.findByKey(row.holdKey)) ?? row;
  }

  private async create(
    input: HighlightTokenReserveInput,
    generation: number,
  ): Promise<{ id: string } | null> {
    try {
      return await this.holds.create({
        jobId: input.jobId,
        userId: input.userId,
        holdKey: input.holdKey,
        requestId: input.requestId,
        generation,
        estimatedTokens: input.estimatedTokens,
      });
    } catch {
      // A second holder created the same attempt first.
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
    }
  }

  /** The one call that counts the estimate at auth. Its answer is checked, never assumed. */
  private async askAuth(
    input: HighlightTokenReserveInput,
    id: string,
  ): Promise<HighlightTokenReservation> {
    let answer: Awaited<ReturnType<HighlightTokenQuotaClient['reserve']>>;
    try {
      answer = await this.quota.reserve(input.userId, input.estimatedTokens);
    } catch (error: unknown) {
      // Whether auth counted it is unknown: it is left alone (counted until the window resets).
      this.logger.warn(
        `token hold not confirmed jobId=${input.jobId} ${highlightTokenErrorName(error)}`,
      );
      await this.holds.claimRelease(id);
      return { kind: HighlightTokenReserveKind.UNAVAILABLE };
    }
    if (!answer.ok) {
      await this.holds.claimRelease(id);
      return { kind: HighlightTokenReserveKind.EMPTY };
    }
    if (!(await this.holds.markOpen(id, answer.held))) {
      // The sweep ended this row while auth answered: give the count back, make no call.
      await this.giveBack(input.userId, answer.held);
      return { kind: HighlightTokenReserveKind.UNAVAILABLE };
    }
    return {
      kind: HighlightTokenReserveKind.HELD,
      hold: { id, userId: input.userId, heldTokens: answer.held },
    };
  }

  private async recover(row: HighlightTokenHoldRow): Promise<void> {
    if (row.state === HighlightTokenHoldState.SETTLING) {
      // Usage was claimed and auth called at most once; nothing more can be known or done.
      await this.holds.markSettled(row.id);
      return;
    }
    const recorded =
      row.state === HighlightTokenHoldState.OPEN
        ? await this.holds.findRecordedUsage(row.jobId, row.requestId)
        : null;
    const hold = { id: row.id, userId: row.userId, heldTokens: row.heldTokens ?? 0 };
    if (recorded === null) {
      await this.release(hold);
      return;
    }
    await this.settle(hold, recorded);
    this.logger.warn(`settled an abandoned token hold jobId=${row.jobId} holdId=${row.id}`);
  }

  private async giveBack(userId: string, heldTokens: number): Promise<void> {
    if (heldTokens === 0) return;
    try {
      await this.quota.release(userId, heldTokens);
    } catch (error: unknown) {
      this.logger.error(`token hold not given back ${highlightTokenErrorName(error)}`);
    }
  }
}
