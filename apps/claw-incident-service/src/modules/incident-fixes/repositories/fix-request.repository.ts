import { and, or } from '@prisma/orm-postgres/orm-client';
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
    const cleared = { claimTokenHash: null, claimExpiresAt: null };
    await this.prisma.orm.public.FixRequest.where({ state: FixRequestState.CLAIMED })
      .where((request) => and(request.claimExpiresAt.lte(now), request.attempts.gte(maxAttempts)))
      .updateAndCount({ ...cleared, state: FixRequestState.FAILED });
    await this.prisma.orm.public.FixRequest.where({ state: FixRequestState.CLAIMED })
      .where((request) => request.claimExpiresAt.lte(now))
      .updateAndCount({ ...cleared, state: FixRequestState.PROPOSED });
    // The limit may have been lowered since the request went back to the queue.
    await this.prisma.orm.public.FixRequest.where({ state: FixRequestState.PROPOSED })
      .where((request) => request.attempts.gte(maxAttempts))
      .updateAndCount({ state: FixRequestState.FAILED });
  }

  async countOpen(): Promise<number> {
    return this.prisma.orm.public.FixRequest.where((request) =>
      request.state.in([
        FixRequestState.PROPOSED,
        FixRequestState.CLAIMED,
        FixRequestState.PREPARED,
      ]),
    )
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  /** Groups with enough reports and severity that never had a request. The overflow group is never one. */
  async findCandidates(rules: FixCandidateRules): Promise<Incident[]> {
    return this.prisma.orm.public.Incident.where({ state: IncidentState.GROUPED })
      .where((incident) =>
        and(
          incident.fingerprint.neq(INCIDENT_OVERFLOW_FINGERPRINT),
          incident.count.gte(rules.minOccurrences),
          incident.severity.in(rules.severities),
          incident.fixRequest.none(),
        ),
      )
      .orderBy([(incident) => incident.lastSeenAt.desc(), (incident) => incident.id.desc()])
      .limit(rules.scanLimit)
      .all();
  }

  /** The distinct accounts behind a group. Used only to count the enrolled ones; never returned to anyone. */
  async findReporters(incidentId: string): Promise<string[]> {
    const rows = await this.prisma.orm.public.IncidentEvent.where({
      incidentId,
      trustStatus: IncidentTrustStatus.VALIDATED,
    })
      .select('userId')
      .distinct('userId')
      .all();
    return rows.map(({ userId }) => userId);
  }

  async propose(incidentId: string): Promise<void> {
    await this.prisma.orm.public.FixRequest.createAndCount([{ incidentId }], {
      onConflict: 'skip',
    });
  }

  async findProposed(take: number): Promise<FixRequest[]> {
    return this.prisma.orm.public.FixRequest.where({ state: FixRequestState.PROPOSED })
      .orderBy([(request) => request.createdAt.asc(), (request) => request.id.asc()])
      .limit(take)
      .all();
  }

  /**
   * Null when the day's money is used up, or another runner took it or holds any other one: the database allows a
   * single CLAIMED row. The money is reserved in the same transaction, so it is kept only with the claim.
   */
  async claim(input: FixClaimInput, spend: FixSpendInput): Promise<FixRequest | null> {
    const { id, ...data } = input;
    const { day, cents, dailyCapCents } = spend;
    return this.prisma
      .transaction(async (transaction) => {
        await transaction.orm.public.FixSpend.createAndCount([{ day }], { onConflict: 'skip' });
        const room = await transaction.orm.public.FixSpend.where({ day })
          .where((row) => row.reservedCents.lte(dailyCapCents - cents))
          .updateAndCount((row, { fns }) => ({
            reservedCents: fns.raw`${row.reservedCents} + ${cents}`.returns('pg/int4@1'),
          }));
        if (room !== 1) return null;
        const count = await transaction.orm.public.FixRequest.where({
          id,
          state: FixRequestState.PROPOSED,
        }).updateAndCount((request, { fns }) => ({
          ...data,
          state: FixRequestState.CLAIMED,
          attempts: fns.raw`${request.attempts} + ${1}`.returns('pg/int4@1'),
        }));
        if (count !== 1) {
          await transaction.orm.public.FixSpend.where({ day }).updateAndCount((row, { fns }) => ({
            reservedCents: fns.raw`${row.reservedCents} + ${-cents}`.returns('pg/int4@1'),
          }));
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
        return transaction.orm.public.FixRequest.where({ id }).first();
      })
      .catch(nullOnUniqueViolation);
  }

  /** Report text of `userIds` only: the accounts that are enrolled now, not all that ever reported. */
  async findSamples(
    incidentId: string,
    userIds: string[],
    take: number,
  ): Promise<FixEvidenceSample[]> {
    const rows = await this.prisma.orm.public.IncidentEvent.where({
      incidentId,
      trustStatus: IncidentTrustStatus.VALIDATED,
    })
      .where((event) => event.userId.in(userIds))
      .orderBy((event) => event.receivedAt.desc())
      .distinct('sanitizedMessage', 'logTail', 'errorCode')
      .select(...FIX_EVIDENCE_SELECT)
      .limit(take)
      .all();
    return rows.map(({ sanitizedMessage, ...row }) => ({ ...row, message: sanitizedMessage }));
  }

  async findIncident(id: string): Promise<Incident | null> {
    return this.prisma.orm.public.Incident.where({ id }).first();
  }

  /** Only the holder of the live claim can write its result. False for anybody else, or too late. */
  async saveResult(input: FixResultInput): Promise<boolean> {
    const { id, claimTokenHash, now, ...data } = input;
    return this.prisma.transaction(async (transaction) => {
      const count = await transaction.orm.public.FixRequest.where({
        id,
        claimTokenHash,
        state: FixRequestState.CLAIMED,
      })
        .where((request) => request.claimExpiresAt.gt(now))
        .updateAndCount({ ...data, claimTokenHash: null, claimExpiresAt: null });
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
    return this.prisma.orm.public.FixRequest.where({ id }).first();
  }

  /** Newest first, starting after `position`. */
  async findPage(position: FixRequest | null, take: number): Promise<FixRequest[]> {
    return this.prisma.orm.public.FixRequest.with((query) =>
      position === null
        ? query
        : query.where((request) =>
            or(
              request.createdAt.lt(position.createdAt),
              and(request.createdAt.eq(position.createdAt), request.id.lt(position.id)),
            ),
          ),
    )
      .orderBy([(request) => request.createdAt.desc(), (request) => request.id.desc()])
      .limit(take)
      .all();
  }

  /** Null when the request is not in one of the `from` states any more. */
  async review(input: FixReviewInput): Promise<FixRequest | null> {
    return this.prisma.transaction(async (transaction) => {
      const count = await transaction.orm.public.FixRequest.where({ id: input.id })
        .where((request) => request.state.in(input.from))
        .updateAndCount({ state: input.to });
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
      return transaction.orm.public.FixRequest.where({ id: input.id }).first();
    });
  }
}
