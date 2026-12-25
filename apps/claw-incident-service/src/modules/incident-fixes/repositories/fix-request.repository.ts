import { Inject, Injectable } from '@nestjs/common';

import type { FixRequest, Incident } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { INCIDENT_FIX_RUNNER_ACTOR } from '../../incidents/constants/incident-fix.constants';
import { INCIDENT_OVERFLOW_FINGERPRINT } from '../../incidents/constants/incident-redis.constants';
import { INCIDENT_AUDIT } from '../../incidents/constants/incident-tokens.constants';
import { IncidentAuditAction } from '../../incidents/enums/incident-audit-action.enum';
import {
  FixRequestState,
  IncidentState,
  IncidentTrustStatus,
} from '../../incidents/enums/incident-stored.enum';
import type { FixEvidenceSample } from '../../incidents/types/incident-fix.types';
import type { IncidentAuditPort } from '../../incidents/types/incident-ports.types';
import { FIX_EVIDENCE_SELECT } from '../constants/incident-fixes.constants';
import type {
  FixCandidateRules,
  FixClaimInput,
  FixResultInput,
  FixReviewInput,
  FixSpendInput,
} from '../types/incident-fixes.types';
import { nullOnUniqueViolation } from '../utilities/fix-request.utility';

/** Every state change is one conditional write, so a late or second caller changes nothing. */
@Injectable()
export class FixRequestRepository {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(INCIDENT_AUDIT) private readonly audit: IncidentAuditPort,
  ) {}

  /** A claim whose time ran out goes back to the queue, or fails for good when no attempt is left. */
  async releaseExpired(now: Date, maxAttempts: number): Promise<void> {
    const expired = { state: FixRequestState.CLAIMED, claimExpiresAt: { lte: now } };
    const cleared = { claimTokenHash: null, claimExpiresAt: null };
    await this.prisma.fixRequest.updateMany({
      where: { ...expired, attempts: { gte: maxAttempts } },
      data: { ...cleared, state: FixRequestState.FAILED },
    });
    await this.prisma.fixRequest.updateMany({
      where: expired,
      data: { ...cleared, state: FixRequestState.PROPOSED },
    });
    // The limit may have been lowered since the request went back to the queue.
    await this.prisma.fixRequest.updateMany({
      where: { state: FixRequestState.PROPOSED, attempts: { gte: maxAttempts } },
      data: { state: FixRequestState.FAILED },
    });
  }

  async countOpen(): Promise<number> {
    return this.prisma.fixRequest.count({
      where: {
        state: {
          in: [FixRequestState.PROPOSED, FixRequestState.CLAIMED, FixRequestState.PREPARED],
        },
      },
    });
  }

  /** Groups with enough reports and severity that never had a request. The overflow group is never one. */
  async findCandidates(rules: FixCandidateRules): Promise<Incident[]> {
    return this.prisma.incident.findMany({
      where: {
        state: IncidentState.GROUPED,
        fingerprint: { not: INCIDENT_OVERFLOW_FINGERPRINT },
        count: { gte: rules.minOccurrences },
        severity: { in: rules.severities },
        fixRequest: { is: null },
      },
      orderBy: [{ lastSeenAt: 'desc' }, { id: 'desc' }],
      take: rules.scanLimit,
    });
  }

  /** The distinct accounts behind a group. Used only to count the enrolled ones; never returned to anyone. */
  async findReporters(incidentId: string): Promise<string[]> {
    const rows = await this.prisma.incidentEvent.findMany({
      where: { incidentId, trustStatus: IncidentTrustStatus.VALIDATED },
      select: { userId: true },
      distinct: ['userId'],
    });
    return rows.map(({ userId }) => userId);
  }

  async propose(incidentId: string): Promise<void> {
    await this.prisma.fixRequest.createMany({ data: [{ incidentId }], skipDuplicates: true });
  }

  async findProposed(take: number): Promise<FixRequest[]> {
    return this.prisma.fixRequest.findMany({
      where: { state: FixRequestState.PROPOSED },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      take,
    });
  }

  /**
   * Null when the day's money is used up, or another runner took it or holds any other one: the database allows a
   * single CLAIMED row. The money is reserved in the same transaction, so it is kept only with the claim.
   */
  async claim(input: FixClaimInput, spend: FixSpendInput): Promise<FixRequest | null> {
    const { id, ...data } = input;
    const { day, cents, dailyCapCents } = spend;
    return this.prisma
      .$transaction(async (transaction) => {
        await transaction.fixSpend.createMany({ data: [{ day }], skipDuplicates: true });
        const room = await transaction.fixSpend.updateMany({
          where: { day, reservedCents: { lte: dailyCapCents - cents } },
          data: { reservedCents: { increment: cents } },
        });
        if (room.count !== 1) return null;
        const { count } = await transaction.fixRequest.updateMany({
          where: { id, state: FixRequestState.PROPOSED },
          data: { ...data, state: FixRequestState.CLAIMED, attempts: { increment: 1 } },
        });
        if (count !== 1) {
          await transaction.fixSpend.updateMany({
            where: { day },
            data: { reservedCents: { increment: -cents } },
          });
          return null;
        }
        await this.audit.record(
          {
            actorId: INCIDENT_FIX_RUNNER_ACTOR,
            action: IncidentAuditAction.FIX_CLAIMED,
            target: id,
            after: input.runnerId,
          },
          transaction,
        );
        return transaction.fixRequest.findUnique({ where: { id } });
      })
      .catch(nullOnUniqueViolation);
  }

  /** Report text of `userIds` only: the accounts that are enrolled now, not all that ever reported. */
  async findSamples(
    incidentId: string,
    userIds: string[],
    take: number,
  ): Promise<FixEvidenceSample[]> {
    const rows = await this.prisma.incidentEvent.findMany({
      where: { incidentId, userId: { in: userIds }, trustStatus: IncidentTrustStatus.VALIDATED },
      select: FIX_EVIDENCE_SELECT,
      distinct: ['sanitizedMessage', 'logTail', 'errorCode'],
      orderBy: { receivedAt: 'desc' },
      take,
    });
    return rows.map(({ sanitizedMessage, ...row }) => ({ ...row, message: sanitizedMessage }));
  }

  async findIncident(id: string): Promise<Incident | null> {
    return this.prisma.incident.findUnique({ where: { id } });
  }

  /** Only the holder of the live claim can write its result. False for anybody else, or too late. */
  async saveResult(input: FixResultInput): Promise<boolean> {
    const { id, claimTokenHash, now, ...data } = input;
    return this.prisma.$transaction(async (transaction) => {
      const { count } = await transaction.fixRequest.updateMany({
        where: {
          id,
          claimTokenHash,
          state: FixRequestState.CLAIMED,
          claimExpiresAt: { gt: now },
        },
        data: { ...data, claimTokenHash: null, claimExpiresAt: null },
      });
      if (count !== 1) return false;
      await this.audit.record(
        {
          actorId: INCIDENT_FIX_RUNNER_ACTOR,
          action: IncidentAuditAction.FIX_RESULT_RECEIVED,
          target: id,
          after: data.state,
        },
        transaction,
      );
      return true;
    });
  }

  async findById(id: string): Promise<FixRequest | null> {
    return this.prisma.fixRequest.findUnique({ where: { id } });
  }

  /** Newest first, starting after `position`. */
  async findPage(position: FixRequest | null, take: number): Promise<FixRequest[]> {
    return this.prisma.fixRequest.findMany({
      where:
        position === null
          ? {}
          : {
              OR: [
                { createdAt: { lt: position.createdAt } },
                { createdAt: position.createdAt, id: { lt: position.id } },
              ],
            },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take,
    });
  }

  /** Null when the request is not in one of the `from` states any more. */
  async review(input: FixReviewInput): Promise<FixRequest | null> {
    return this.prisma.$transaction(async (transaction) => {
      const { count } = await transaction.fixRequest.updateMany({
        where: { id: input.id, state: { in: input.from } },
        data: { state: input.to },
      });
      if (count !== 1) return null;
      await this.audit.record(
        {
          actorId: input.actorId,
          action: IncidentAuditAction.FIX_REVIEWED,
          target: input.id,
          after: input.to,
          reason: input.reason,
        },
        transaction,
      );
      return transaction.fixRequest.findUnique({ where: { id: input.id } });
    });
  }
}
