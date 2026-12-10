import { Injectable } from '@nestjs/common';

import {
  HighlightChargeKind,
  type HighlightJob,
  HighlightJobStatus,
  HighlightSpendKind,
  type HighlightSpendReservation,
  type HighlightUsageCharge,
  LiveOwedOutcome,
  Prisma,
} from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { HIGHLIGHT_MODEL_LEDGER_KEY_SEPARATOR } from '../constants/highlight-billing.constants';
import { HIGHLIGHT_STOPPED_JOB_STATUSES } from '../constants/highlight-spend-status.constants';
import { HighlightFixedCommitKind } from '../enums/highlight-fixed-commit-kind.enum';
import { HighlightReserveRecordKind } from '../enums/highlight-reserve-record-kind.enum';
import type {
  HighlightFixedLedgerEntry,
  HighlightOpenReservation,
  HighlightReserveRecord,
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
    return this.prisma.highlightUsageCharge.findUnique({ where: { idempotencyKey } });
  }

  /** The open reservation of a key, if one is open (`active_key` is unique while open). */
  findActiveReservation(reservationKey: string): Promise<HighlightSpendReservation | null> {
    return this.prisma.highlightSpendReservation.findUnique({
      where: { activeKey: reservationKey },
    });
  }

  /** auth confirmed the money of a fixed charge: nothing is left to collect. */
  async markCollected(chargeKey: string): Promise<void> {
    await this.prisma.liveOwedCharge.updateMany({
      where: { chargeKey, settledAt: null },
      data: { settledAt: new Date(), outcome: LiveOwedOutcome.COLLECTED },
    });
  }

  /** A zero-price unit: kept for the record, moves no counter. A repeat is ignored. */
  async recordZeroCharge(entry: HighlightFixedLedgerEntry): Promise<void> {
    await this.prisma.highlightUsageCharge.createMany({ data: [entry], skipDuplicates: true });
  }

  /** Check and reserve in one step: `charged + open + next <= approved`. */
  reserve(request: HighlightSpendRequest): Promise<HighlightReserveRecord> {
    return this.prisma.$transaction((tx) => this.reserveLocked(tx, request));
  }

  /** Every hold id these jobs ever reserved under, settled ones included. */
  listHoldKeys(jobIds: readonly string[]): Promise<HighlightHoldKey[]> {
    return this.prisma.highlightSpendReservation.findMany({
      where: { jobId: { in: [...jobIds] } },
      select: { jobId: true, kind: true, reservationKey: true },
    });
  }

  /** The job's open reservations, with the job's current lease generation. */
  findOpenForJob(jobId: string): Promise<HighlightOpenReservation[]> {
    return this.prisma.highlightSpendReservation.findMany({
      where: { jobId, settledAt: null },
      include: { job: { select: { generation: true } } },
    });
  }

  /** Open reservations whose job has no lease holder since before `leaseEndedBefore`. */
  findAbandoned(leaseEndedBefore: Date, limit: number): Promise<HighlightOpenReservation[]> {
    return this.prisma.highlightSpendReservation.findMany({
      where: {
        settledAt: null,
        createdAt: { lt: leaseEndedBefore },
        job: {
          OR: [{ leaseExpiresAt: null }, { leaseExpiresAt: { lt: leaseEndedBefore } }],
        },
      },
      include: { job: { select: { generation: true } } },
      orderBy: { createdAt: 'asc' },
      take: limit,
    });
  }

  /** What the gateway recorded under a request id before it could settle, if anything. */
  async findRecordedCallCharge(jobId: string, requestId: string): Promise<bigint | null> {
    const call = await this.prisma.highlightModelCall.findUnique({ where: { requestId } });
    return call?.jobId === jobId ? call.chargedMicroUsd : null;
  }

  async attachPaygHold(ticketId: string, paygReservationId: string): Promise<void> {
    await this.prisma.highlightSpendReservation.updateMany({
      where: { id: ticketId, settledAt: null },
      data: { paygReservationId },
    });
  }

  /**
   * Settles a reservation once. `actualMicroUsd` null counts the reserved maximum. Returns what was
   * counted (the first settlement's figure on a repeat), or null when the row is gone with its job.
   */
  settle(ticketId: string, actualMicroUsd: bigint | null): Promise<bigint | null> {
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.highlightSpendReservation.findUnique({ where: { id: ticketId } });
      if (row === null) return null;
      if (row.settledAt !== null) return row.countedMicroUsd ?? 0n;
      const job = await this.lockJob(tx, row.jobId);
      if (job === null) return null;
      const counted = actualMicroUsd ?? row.reservedMicroUsd;
      if (!(await this.close(tx, ticketId, counted))) {
        const settled = await tx.highlightSpendReservation.findUnique({ where: { id: ticketId } });
        return settled?.countedMicroUsd ?? 0n;
      }
      await this.addCharged(tx, row.jobId, counted);
      if (row.kind === HighlightSpendKind.MODEL && counted > 0n) {
        await tx.highlightUsageCharge.create({
          data: {
            idempotencyKey: `${row.reservationKey}${HIGHLIGHT_MODEL_LEDGER_KEY_SEPARATOR}${row.id}`,
            userId: row.userId,
            jobId: row.jobId,
            kind: HighlightChargeKind.MODEL,
            units: 1,
            microUsd: counted,
            policyVersion: job.policyVersion,
          },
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
    return this.prisma.$transaction(async (tx) => {
      const job = await this.lockJob(tx, entry.jobId);
      const row = await tx.highlightSpendReservation.findUnique({ where: { id: ticketId } });
      if (job === null || row?.generation !== job.generation) {
        return HighlightFixedCommitKind.LEASE_LOST;
      }
      if (!(await this.close(tx, ticketId, entry.microUsd))) {
        return HighlightFixedCommitKind.LEASE_LOST;
      }
      await tx.highlightUsageCharge.create({ data: entry });
      await this.addCharged(tx, entry.jobId, entry.microUsd);
      if (entry.reservationId !== null && entry.microUsd > 0n) {
        await tx.liveOwedCharge.create({ data: highlightOwedCharge(entry, entry.reservationId) });
      }
      return HighlightFixedCommitKind.COMMITTED;
    });
  }

  private async reserveLocked(
    tx: Prisma.TransactionClient,
    request: HighlightSpendRequest,
  ): Promise<HighlightReserveRecord> {
    const job = await this.lockJob(tx, request.jobId);
    if (job === null || this.isStopped(job)) {
      return { kind: HighlightReserveRecordKind.JOB_STOPPED };
    }
    const busy = await tx.highlightSpendReservation.findUnique({
      where: { activeKey: request.reservationKey },
    });
    if (busy !== null) return { kind: HighlightReserveRecordKind.KEY_BUSY };
    const open = await tx.highlightSpendReservation.aggregate({
      where: { jobId: request.jobId, settledAt: null },
      _sum: { reservedMicroUsd: true },
    });
    const committed = job.chargedMicroUsd + (open._sum.reservedMicroUsd ?? 0n);
    if (committed + request.maxMicroUsd > job.approvedMaxMicroUsd) {
      return { kind: HighlightReserveRecordKind.CAP_EXCEEDED };
    }
    const row = await tx.highlightSpendReservation.create({
      data: {
        jobId: request.jobId,
        userId: job.userId,
        kind: request.kind,
        reservationKey: request.reservationKey,
        activeKey: request.reservationKey,
        generation: job.generation,
        reservedMicroUsd: request.maxMicroUsd,
      },
    });
    return {
      kind: HighlightReserveRecordKind.RESERVED,
      ticket: { ticketId: row.id, jobId: row.jobId, reservedMicroUsd: row.reservedMicroUsd },
    };
  }

  private async lockJob(tx: Prisma.TransactionClient, jobId: string): Promise<HighlightJob | null> {
    await tx.$queryRaw`SELECT id FROM highlight_jobs WHERE id = ${jobId} FOR UPDATE`;
    return tx.highlightJob.findUnique({ where: { id: jobId } });
  }

  private isStopped(job: HighlightJob): boolean {
    const stopped: readonly HighlightJobStatus[] = HIGHLIGHT_STOPPED_JOB_STATUSES;
    return (
      stopped.includes(job.status) ||
      job.cancelRequestedAt !== null ||
      job.deleteRequestedAt !== null
    );
  }

  private async close(
    tx: Prisma.TransactionClient,
    ticketId: string,
    counted: bigint,
  ): Promise<boolean> {
    const closed = await tx.highlightSpendReservation.updateMany({
      where: { id: ticketId, settledAt: null },
      data: { settledAt: new Date(), countedMicroUsd: counted, activeKey: null },
    });
    return closed.count === 1;
  }

  private async addCharged(
    tx: Prisma.TransactionClient,
    jobId: string,
    microUsd: bigint,
  ): Promise<void> {
    if (microUsd === 0n) return;
    await tx.highlightJob.update({
      where: { id: jobId },
      data: { chargedMicroUsd: { increment: microUsd } },
    });
  }
}
