import { requireRow, withRelation } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { DeepResearchExtendRefusal } from '@claw/shared-types';

import {
  DeepResearchAdmissionBilling,
  DeepResearchAdmissionState,
  DeepResearchExtensionState,
} from '../../../generated/prisma';
import { type PrismaSession } from '../../../generated/prisma/client';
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
    return this.prisma.transaction(async (tx) => {
      // Always the day before the row: a start takes them in this order too.
      await this.admissions.lockDay(tx, ask.userId);
      const row = await this.lockAdmission(tx, input.admissionId);
      const notActive = {
        kind: 'refused',
        refusal: DeepResearchExtendRefusal.NOT_ACTIVE,
      } as const;
      if (row === null) return notActive;
      const known = await tx.orm.public.DeepResearchBudgetExtension.where({
        admissionId: row.id,
        approvalKey: ask.approvalKey,
      })
        .orderBy((extension) => extension.attempt.desc())
        .first();
      if (known !== null) return this.answerKnown(row, known, input);
      if (!DeepResearchExtensionRepository.isRunningWalletJob(row)) return notActive;
      const topUps = await tx.orm.public.DeepResearchBudgetExtension.where({
        admissionId: row.id,
        attempt: row.attempt,
      })
        .orderBy((extension) => extension.sequence.asc())
        .all();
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
      const extension = await tx.orm.public.DeepResearchBudgetExtension.create({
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
    return this.prisma.transaction(async (tx) => {
      const row = await this.lockAdmission(tx, extension.admissionId);
      const current = requireRow(
        await tx.orm.public.DeepResearchBudgetExtension.where({ id: extension.id }).first(),
        'DeepResearchBudgetExtension',
      );
      if (current.state !== DeepResearchExtensionState.PENDING) return current;
      const running =
        row !== null &&
        row.attempt === current.attempt &&
        DeepResearchExtensionRepository.isRunningWalletJob(row);
      const refusal = running ? unpaid : DeepResearchExtendRefusal.NOT_ACTIVE;
      return tx.orm.public.DeepResearchBudgetExtension.where({ id: current.id })
        .updateFirst({
          state:
            refusal === null
              ? DeepResearchExtensionState.APPLIED
              : DeepResearchExtensionState.REFUSED,
          refusal,
          decidedAt: now,
        })
        .then((written) => requireRow(written, 'DeepResearchBudgetExtension'));
    });
  }

  async isPending(id: string): Promise<boolean> {
    const found = await this.prisma.orm.public.DeepResearchBudgetExtension.where({ id })
      .select('state')
      .first();
    return found?.state === DeepResearchExtensionState.PENDING;
  }

  /** Refused top-ups of before then that the sweep has not looked at, the oldest first. */
  async listUnchecked(before: Date, limit: number): Promise<DeepResearchUncheckedTopUp[]> {
    const rows = await this.prisma.orm.public.DeepResearchBudgetExtension.where({
      state: DeepResearchExtensionState.REFUSED,
      refundCheckedAt: null,
    })
      .where((extension) => extension.createdAt.lt(before))
      .select('id', 'creditRequestId')
      .include('admission', (admission) => admission.select('userId', 'requestId', 'createdAt'))
      .orderBy((extension) => extension.createdAt.asc())
      .limit(limit)
      .all();
    return rows.map((row) => withRelation(row, 'admission'));
  }

  async markChecked(id: string, now: Date): Promise<void> {
    await this.prisma.orm.public.DeepResearchBudgetExtension.where({
      id,
      state: DeepResearchExtensionState.REFUSED,
    }).updateAndCount({ refundCheckedAt: now });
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
    tx: PrismaSession,
    id: string,
  ): Promise<DeepResearchAdmissionRow | null> {
    await tx.orm.public.DeepResearchAdmission.where({ id }).updateAndCount(
      (admission, { fns }) => ({
        attempt: fns.add(admission.attempt, 0),
      }),
    );
    return tx.orm.public.DeepResearchAdmission.where({ id }).first();
  }
}
