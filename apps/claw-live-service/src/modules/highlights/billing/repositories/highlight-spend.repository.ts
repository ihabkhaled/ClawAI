import { and, or } from '@prisma/orm-postgres/orm-client';
import { requireRow, withRelation } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import {
  HighlightChargeKind,
  type HighlightJob,
  HighlightJobStatus,
  HighlightSpendKind,
  type HighlightSpendReservation,
  type HighlightUsageCharge,
  LiveOwedOutcome,
} from '../../../../generated/prisma';
import type { PrismaSession } from '../../../../generated/prisma/client';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { HIGHLIGHT_MODEL_LEDGER_KEY_SEPARATOR } from '../constants/highlight-billing.constants';
import { HIGHLIGHT_STOPPED_JOB_STATUSES } from '../constants/highlight-spend-status.constants';
import { HighlightFixedCommitKind } from '../enums/highlight-fixed-commit-kind.enum';
import { HighlightReserveRecordKind } from '../enums/highlight-reserve-record-kind.enum';
import type {
  HighlightFixedLedgerEntry,
  HighlightOpenReservation,
  HighlightPlatformQuoteFacts,
  HighlightReserveRecord,
  HighlightSpendAllowance,
  HighlightSpendRequest,
} from '../types/highlight-billing.types';
import type { HighlightHoldKey } from '../types/highlight-wallet.types';
import { highlightOwedCharge } from '../utilities/highlight-owed-charge.utility';

/**
 * `highlight_spend_reservations`, `highlight_usage_charges` and the job's charged counter. Every
 * write that moves the counter locks the job row first, so spend checks and settlements of one job
 * run one at a time (also across replicas).
 */
@Injectable()
export class HighlightSpendRepository {
  constructor(private readonly prisma: PrismaService) {}

  findCharge(idempotencyKey: string): Promise<HighlightUsageCharge | null> {
    return this.prisma.orm.public.HighlightUsageCharge.where({ idempotencyKey }).first();
  }

  /** What a platform charge is quoted from: the job's plan, its pinned policy, its size and its picks. */
  findQuoteFacts(jobId: string): Promise<HighlightPlatformQuoteFacts | null> {
    return this.prisma.orm.public.HighlightJob.where({ id: jobId })
      .select(
        'userId',
        'planSlug',
        'policyVersion',
        'durationMs',
        'clipCount',
        'clipMinMs',
        'clipMaxMs',
      )
      .include('models', (models) => models.select('position', 'provider', 'model'))
      .first();
  }

  /** The open reservation of a key, if one is open (`active_key` is unique while open). */
  findActiveReservation(reservationKey: string): Promise<HighlightSpendReservation | null> {
    return this.prisma.orm.public.HighlightSpendReservation.where({
      activeKey: reservationKey,
    }).first();
  }

  /** auth confirmed the money of a fixed charge: nothing is left to collect. */
  async markCollected(chargeKey: string): Promise<void> {
    await this.prisma.orm.public.LiveOwedCharge.where({
      chargeKey,
      settledAt: null,
    }).updateAndCount({ settledAt: new Date(), outcome: LiveOwedOutcome.COLLECTED });
  }

  /** A zero-price unit: kept for the record, moves no counter. A repeat is ignored. */
  async recordZeroCharge(entry: HighlightFixedLedgerEntry): Promise<void> {
    await this.prisma.orm.public.HighlightUsageCharge.createAndCount([entry], {
      onConflict: 'skip',
    });
  }

  /** Check and reserve in one step: `charged + open + next <= approved`. */
  reserve(request: HighlightSpendRequest): Promise<HighlightReserveRecord> {
    return this.prisma.transaction((tx) => this.reserveLocked(tx, request));
  }

  /** Every hold id these jobs ever reserved under, settled ones included. */
  async listHoldKeys(jobIds: readonly string[]): Promise<HighlightHoldKey[]> {
    return this.prisma.orm.public.HighlightSpendReservation.where((reservation) =>
      reservation.jobId.in([...jobIds]),
    )
      .select('jobId', 'kind', 'reservationKey')
      .all();
  }

  /** The job's open reservations, with the job's current lease generation. */
  async findOpenForJob(jobId: string): Promise<HighlightOpenReservation[]> {
    const rows = await this.prisma.orm.public.HighlightSpendReservation.where({
      jobId,
      settledAt: null,
    })
      .include('job', (job) => job.select('generation'))
      .all();
    return rows.map((row) => withRelation(row, 'job'));
  }

  /** Open reservations whose job has no lease holder since before `leaseEndedBefore`. */
  async findAbandoned(leaseEndedBefore: Date, limit: number): Promise<HighlightOpenReservation[]> {
    const rows = await this.prisma.orm.public.HighlightSpendReservation.where({ settledAt: null })
      .where((reservation) =>
        and(
          reservation.createdAt.lt(leaseEndedBefore),
          reservation.job.some((job) =>
            or(job.leaseExpiresAt.isNull(), job.leaseExpiresAt.lt(leaseEndedBefore)),
          ),
        ),
      )
      .include('job', (job) => job.select('generation'))
      .orderBy((reservation) => reservation.createdAt.asc())
      .limit(limit)
      .all();
    return rows.map((row) => withRelation(row, 'job'));
  }

  /** What the gateway recorded under a request id before it could settle, if anything. */
  async findRecordedCallCharge(jobId: string, requestId: string): Promise<bigint | null> {
    const call = await this.prisma.orm.public.HighlightModelCall.where({ requestId }).first();
    return call?.jobId === jobId ? call.chargedMicroUsd : null;
  }

  async attachPaygHold(ticketId: string, paygReservationId: string): Promise<void> {
    await this.prisma.orm.public.HighlightSpendReservation.where({
      id: ticketId,
      settledAt: null,
    }).updateAndCount({ paygReservationId });
  }

  /**
   * Settles a reservation once. `actualMicroUsd` null counts the reserved maximum. Returns what was
   * counted (the first settlement's figure on a repeat), or null when the row is gone with its job.
   */
  settle(ticketId: string, actualMicroUsd: bigint | null): Promise<bigint | null> {
    return this.prisma.transaction(async (tx) => {
      const row = await tx.orm.public.HighlightSpendReservation.where({ id: ticketId }).first();
      if (row === null) return null;
      if (row.settledAt !== null) return row.countedMicroUsd ?? 0n;
      const job = await this.lockJob(tx, row.jobId);
      if (job === null) return null;
      const counted = actualMicroUsd ?? row.reservedMicroUsd;
      if (!(await this.close(tx, ticketId, counted))) {
        const settled = await tx.orm.public.HighlightSpendReservation.where({
          id: ticketId,
        }).first();
        return settled?.countedMicroUsd ?? 0n;
      }
      await this.addCharged(tx, row.jobId, counted);
      if (row.kind === HighlightSpendKind.MODEL && counted > 0n) {
        await tx.orm.public.HighlightUsageCharge.create({
          idempotencyKey: `${row.reservationKey}${HIGHLIGHT_MODEL_LEDGER_KEY_SEPARATOR}${row.id}`,
          userId: row.userId,
          jobId: row.jobId,
          kind: HighlightChargeKind.MODEL,
          units: 1,
          microUsd: counted,
          policyVersion: job.policyVersion,
        });
      }
      return counted;
    });
  }

  /**
   * Writes the fixed charge and its owed-charge row, closes its reservation and counts it, in one
   * transaction. A holder
   * whose lease moved on, or whose reservation recovery already closed, writes nothing (LEASE_LOST).
   * A ledger key that already exists rejects with the unique violation and rolls everything back.
   */
  commitFixed(
    ticketId: string,
    entry: HighlightFixedLedgerEntry,
  ): Promise<HighlightFixedCommitKind> {
    return this.prisma.transaction(async (tx) => {
      const job = await this.lockJob(tx, entry.jobId);
      const row = await tx.orm.public.HighlightSpendReservation.where({ id: ticketId }).first();
      if (job === null || row?.generation !== job.generation) {
        return HighlightFixedCommitKind.LEASE_LOST;
      }
      if (!(await this.close(tx, ticketId, entry.microUsd))) {
        return HighlightFixedCommitKind.LEASE_LOST;
      }
      await tx.orm.public.HighlightUsageCharge.create(entry);
      await this.addCharged(tx, entry.jobId, entry.microUsd);
      if (entry.reservationId !== null && entry.microUsd > 0n) {
        await tx.orm.public.LiveOwedCharge.create(highlightOwedCharge(entry, entry.reservationId));
      }
      return HighlightFixedCommitKind.COMMITTED;
    });
  }

  private async reserveLocked(
    tx: PrismaSession,
    request: HighlightSpendRequest,
  ): Promise<HighlightReserveRecord> {
    const job = await this.lockJob(tx, request.jobId);
    if (job === null || this.isStopped(job)) {
      return { kind: HighlightReserveRecordKind.JOB_STOPPED };
    }
    const busy = await tx.orm.public.HighlightSpendReservation.where({
      activeKey: request.reservationKey,
    }).first();
    if (busy !== null) return { kind: HighlightReserveRecordKind.KEY_BUSY };
    const open = await tx.orm.public.HighlightSpendReservation.where({
      jobId: request.jobId,
      settledAt: null,
    }).aggregate((agg) => ({ sumReservedMicroUsd: agg.sumBigInt('reservedMicroUsd') }));
    let maxMicroUsd = request.maxMicroUsd;
    if (request.allowance !== undefined) {
      const room = await this.allowanceRoom(tx, request.jobId, request.allowance);
      if (room <= 0n) return { kind: HighlightReserveRecordKind.ALLOWANCE_SPENT };
      if (room < maxMicroUsd) maxMicroUsd = room;
    }
    const committed = job.chargedMicroUsd + (open.sumReservedMicroUsd ?? 0n);
    if (committed + maxMicroUsd > job.approvedMaxMicroUsd) {
      return { kind: HighlightReserveRecordKind.CAP_EXCEEDED };
    }
    const row = await tx.orm.public.HighlightSpendReservation.create({
      jobId: request.jobId,
      userId: job.userId,
      kind: request.kind,
      reservationKey: request.reservationKey,
      activeKey: request.reservationKey,
      generation: job.generation,
      reservedMicroUsd: maxMicroUsd,
    });
    return {
      kind: HighlightReserveRecordKind.RESERVED,
      ticket: { ticketId: row.id, jobId: row.jobId, reservedMicroUsd: row.reservedMicroUsd },
    };
  }

  /** What the allowance has left: its cap, less the ledger rows and the open reservations of its keys. */
  private async allowanceRoom(
    tx: PrismaSession,
    jobId: string,
    allowance: HighlightSpendAllowance,
  ): Promise<bigint> {
    const startsWith = allowance.keyPrefix;
    const charged = await tx.orm.public.HighlightUsageCharge.where({ jobId })
      .where((charge) => charge.idempotencyKey.like(`${startsWith}%`))
      .aggregate((agg) => ({ sumMicroUsd: agg.sumBigInt('microUsd') }));
    const open = await tx.orm.public.HighlightSpendReservation.where({ jobId, settledAt: null })
      .where((reservation) => reservation.reservationKey.like(`${startsWith}%`))
      .aggregate((agg) => ({ sumReservedMicroUsd: agg.sumBigInt('reservedMicroUsd') }));
    return allowance.capMicroUsd - (charged.sumMicroUsd ?? 0n) - (open.sumReservedMicroUsd ?? 0n);
  }

  private async lockJob(tx: PrismaSession, jobId: string): Promise<HighlightJob | null> {
    return tx.orm.public.HighlightJob.where({ id: jobId }).forUpdate().first();
  }

  private isStopped(job: HighlightJob): boolean {
    const stopped: readonly HighlightJobStatus[] = HIGHLIGHT_STOPPED_JOB_STATUSES;
    return (
      stopped.includes(job.status) ||
      job.cancelRequestedAt !== null ||
      job.deleteRequestedAt !== null
    );
  }

  private async close(tx: PrismaSession, ticketId: string, counted: bigint): Promise<boolean> {
    const closed = await tx.orm.public.HighlightSpendReservation.where({
      id: ticketId,
      settledAt: null,
    }).updateAndCount({ settledAt: new Date(), countedMicroUsd: counted, activeKey: null });
    return closed === 1;
  }

  private async addCharged(tx: PrismaSession, jobId: string, microUsd: bigint): Promise<void> {
    if (microUsd === 0n) return;
    requireRow(
      await tx.orm.public.HighlightJob.where({ id: jobId }).updateFirst((job, { fns }) => ({
        chargedMicroUsd: fns.add(job.chargedMicroUsd, microUsd),
      })),
      'HighlightJob',
    );
  }
}
