import { Injectable } from '@nestjs/common';
import { DeepResearchExtendRefusal } from '@claw/shared-types';

import {
  DeepResearchAdmissionBilling,
  DeepResearchAdmissionState,
  DeepResearchExtensionState,
  type Prisma,
} from '../../../generated/prisma';
import { utcMonthKey } from '../../../common/utilities/period-key.utility';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type DeepResearchAdmissionRow } from '../types/deep-research-allowance.types';
import {
  type DeepResearchExtensionBegin,
  type DeepResearchExtensionBeginInput,
  type DeepResearchExtensionRow,
  type DeepResearchTopUpRef,
  type DeepResearchUncheckedTopUp,
} from '../types/deep-research-extension.types';
import {
  extensionCreditRequestIdFor,
  extensionRefusal,
  sameApproval,
} from '../utilities/deep-research-extension.utility';
import { DeepResearchAdmissionRepository } from './deep-research-admission.repository';

/**
 * The top-ups of a running job. Both steps lock the admission row, which every settlement also writes: a top-up is
 * APPLIED only to a job that is still running, and a settlement reads the final set.
 */
@Injectable()
export class DeepResearchExtensionRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly admissions: DeepResearchAdmissionRepository,
  ) {}

  /**
   * Writes the PENDING row, or says why not. The day's total is counted under the same per-user lock a start takes,
   * and a PENDING top-up already counts, so no two charges can fit under the daily limit together.
   */
  async begin(input: DeepResearchExtensionBeginInput): Promise<DeepResearchExtensionBegin> {
    const { ask, now } = input;
    return this.prisma.$transaction(async (tx) => {
      // Always the day before the row: a start takes them in this order too.
      await this.admissions.lockDay(tx, ask.userId);
      const row = await this.lockAdmission(tx, input.admissionId);
      const notActive = {
        kind: 'refused',
        refusal: DeepResearchExtendRefusal.NOT_ACTIVE,
      } as const;
      if (row === null) return notActive;
      const known = await tx.deepResearchBudgetExtension.findFirst({
        where: { admissionId: row.id, approvalKey: ask.approvalKey },
        orderBy: { attempt: 'desc' },
      });
      if (known !== null) return this.answerKnown(row, known, input);
      if (!DeepResearchExtensionRepository.isRunningWalletJob(row)) return notActive;
      const topUps = await tx.deepResearchBudgetExtension.findMany({
        where: { admissionId: row.id, attempt: row.attempt },
        orderBy: { sequence: 'asc' },
      });
      const open = topUps.find((topUp) => topUp.state === DeepResearchExtensionState.PENDING);
      if (open !== undefined) return { kind: 'undecided', extension: open };
      const refusal = extensionRefusal({
        row,
        addMicroUsd: BigInt(ask.addMicroUsd),
        expectedTotalMicroUsd: BigInt(ask.expectedTotalMicroUsd),
        applied: topUps.filter((topUp) => topUp.state === DeepResearchExtensionState.APPLIED),
        chargedTodayMicroUsd: await this.admissions.chargedToday(
          tx,
          row.userId,
          utcMonthKey(now),
          now,
        ),
        mayStart: input.mayStart,
        dailyChargeCapMicroUsd: input.dailyChargeCapMicroUsd,
        maxExtensionsPerJob: input.maxExtensionsPerJob,
        minTopUpMicroUsd: input.minTopUpMicroUsd,
        maxBudgetMicroUsd: input.maxBudgetMicroUsd,
      });
      const sequence = (topUps.at(-1)?.sequence ?? 0) + 1;
      const extension = await tx.deepResearchBudgetExtension.create({
        data: {
          admissionId: row.id,
          attempt: row.attempt,
          sequence,
          approvalKey: ask.approvalKey,
          pauseId: ask.pauseId,
          addMicroUsd: BigInt(ask.addMicroUsd),
          expectedTotalMicroUsd: BigInt(ask.expectedTotalMicroUsd),
          creditRequestId: extensionCreditRequestIdFor(row, sequence),
          createdAt: now,
          ...(refusal === null
            ? {}
            : { state: DeepResearchExtensionState.REFUSED, refusal, decidedAt: now }),
        },
      });
      return { kind: refusal === null ? 'owned' : 'decided', extension };
    });
  }

  /**
   * Ends a PENDING top-up and returns it as it now stands; one that was already decided is returned untouched.
   * `unpaid` = why it is refused when no money was taken; null = the money was taken.
   */
  async decide(
    extension: DeepResearchTopUpRef,
    unpaid: DeepResearchExtendRefusal | null,
    now: Date,
  ): Promise<DeepResearchExtensionRow> {
    return this.prisma.$transaction(async (tx) => {
      const row = await this.lockAdmission(tx, extension.admissionId);
      const current = await tx.deepResearchBudgetExtension.findUniqueOrThrow({
        where: { id: extension.id },
      });
      if (current.state !== DeepResearchExtensionState.PENDING) return current;
      const running =
        row !== null &&
        row.attempt === current.attempt &&
        DeepResearchExtensionRepository.isRunningWalletJob(row);
      const refusal = running ? unpaid : DeepResearchExtendRefusal.NOT_ACTIVE;
      return tx.deepResearchBudgetExtension.update({
        where: { id: current.id },
        data: {
          state:
            refusal === null
              ? DeepResearchExtensionState.APPLIED
              : DeepResearchExtensionState.REFUSED,
          refusal,
          decidedAt: now,
        },
      });
    });
  }

  async isPending(id: string): Promise<boolean> {
    const found = await this.prisma.deepResearchBudgetExtension.findUnique({
      where: { id },
      select: { state: true },
    });
    return found?.state === DeepResearchExtensionState.PENDING;
  }

  /** Refused top-ups of before then that the sweep has not looked at, the oldest first. */
  async listUnchecked(before: Date, limit: number): Promise<DeepResearchUncheckedTopUp[]> {
    return this.prisma.deepResearchBudgetExtension.findMany({
      where: {
        state: DeepResearchExtensionState.REFUSED,
        refundCheckedAt: null,
        createdAt: { lt: before },
      },
      orderBy: { createdAt: 'asc' },
      take: limit,
      select: {
        id: true,
        creditRequestId: true,
        admission: { select: { userId: true, requestId: true, createdAt: true } },
      },
    });
  }

  async markChecked(id: string, now: Date): Promise<void> {
    await this.prisma.deepResearchBudgetExtension.updateMany({
      where: { id, state: DeepResearchExtensionState.REFUSED },
      data: { refundCheckedAt: now },
    });
  }

  private answerKnown(
    row: DeepResearchAdmissionRow,
    extension: DeepResearchExtensionRow,
    { ask }: DeepResearchExtensionBeginInput,
  ): DeepResearchExtensionBegin {
    if (!sameApproval(extension, ask)) {
      return { kind: 'refused', refusal: DeepResearchExtendRefusal.CONFLICT };
    }
    if (extension.attempt !== row.attempt) {
      // It was given for an attempt that is over; its money went back with that attempt.
      return { kind: 'refused', refusal: DeepResearchExtendRefusal.NOT_ACTIVE };
    }
    return {
      kind: extension.state === DeepResearchExtensionState.PENDING ? 'undecided' : 'decided',
      extension,
    };
  }

  private static isRunningWalletJob(row: DeepResearchAdmissionRow): boolean {
    return (
      row.billing === DeepResearchAdmissionBilling.WALLET &&
      row.state === DeepResearchAdmissionState.ACTIVE
    );
  }

  /** A write that changes nothing takes the row lock; the read after it sees the last committed state. */
  private async lockAdmission(
    tx: Prisma.TransactionClient,
    id: string,
  ): Promise<DeepResearchAdmissionRow | null> {
    await tx.deepResearchAdmission.updateMany({
      where: { id },
      data: { attempt: { increment: 0 } },
    });
    return tx.deepResearchAdmission.findUnique({ where: { id } });
  }
}
