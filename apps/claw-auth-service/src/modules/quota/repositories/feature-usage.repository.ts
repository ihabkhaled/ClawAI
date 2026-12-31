import { and, or } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  type FeatureCap,
  type FeatureCapReservation,
  type FeatureCapsReservation,
  type FeatureHoldInput,
  type HeldFeature,
  type HoldLease,
  type HoldSettlement,
  type TryRefundPlace,
} from '../types/quota.types';
import { fileTryEndVerdict, type FileTryTurn, parseFileHoldKey } from '@claw/shared-types';
import { releaseReasonOf } from '../utilities/release-reason.utility';
import { FILE_ALLOWANCE_FEATURES } from '../constants/file-quota.constants';
import {
  ABANDONED_CODE,
  CLEARED_TRY_END,
  TURN_COUNT_ROW_LIMIT,
} from '../constants/file-try-refund.constants';
import { FileTryRefundState } from '../enums/file-try-refund-state.enum';
import {
  type FeatureUsageRecord,
  FeatureUsageState,
  type PlanFeatureKey,
  type PlanFeatureWindow,
} from '../../../generated/prisma';
import { type PrismaModels } from '../../../generated/prisma/client';

@Injectable()
export class FeatureUsageRepository {
  constructor(private readonly prisma: PrismaService) {}

  // Reservation is keyed by (user, feature, requestId), so a retried request
  // reuses its reservation instead of burning a second lifetime trial.
  async reserve(params: {
    userId: string;
    planId: string | null;
    feature: PlanFeatureKey;
    window: PlanFeatureWindow;
    periodKey: string;
    requestId: string;
  }): Promise<FeatureUsageRecord> {
    return this.prisma.orm.public.FeatureUsageRecord.upsert({
      create: {
        userId: params.userId,
        planId: params.planId,
        feature: params.feature,
        window: params.window,
        periodKey: params.periodKey,
        requestId: params.requestId,
        state: FeatureUsageState.RESERVED,
      },
      update: {},
      conflictOn: ['userId', 'feature', 'requestId'],
    });
  }

  /** One cap over the run's own period; `limit: null` means uncapped. */
  async reserveWithinLimit(
    params: FeatureHoldInput & { limit: number | null },
  ): Promise<
    | (Extract<FeatureCapReservation, { held: true }> & HeldFeature)
    | Extract<FeatureCapReservation, { held: false }>
  > {
    const { limit, ...hold } = params;
    const caps =
      limit === null ? [] : [{ limit, window: hold.window, where: { periodKey: hold.periodKey } }];
    const outcome = await this.reserveWithinCaps(hold, caps);
    return outcome.held ? outcome : { held: false, used: outcome.used };
  }

  // Counts and write happen in one transaction under a per-(user, feature) advisory
  // lock, so two concurrent reservations cannot both read "under the cap" and both
  // insert. The lock is released at commit. Caps are checked in order and the first
  // full one is reported; no cap means uncapped.
  //
  // Retry semantics, keyed by requestId:
  //  - RESERVED or CONSUMED row: returned as is, with no cap check. The retry is the
  //    same run, and it already counts. `existing` names that state, so a caller can
  //    skip work that is running or done; it is null for a hold taken by this call.
  //    A caller with a lease takes over a RESERVED row whose own lease ran out: that run
  //    died. The lock makes the second of two such callers find the lease of the first.
  //  - RELEASED row: revived to RESERVED, but only after the cap check, since the
  //    freed slot may have been taken meanwhile.
  //  - no row: cap check, then insert.
  async reserveWithinCaps(
    params: FeatureHoldInput,
    caps: readonly FeatureCap[],
  ): Promise<
    | (Extract<FeatureCapsReservation, { held: true }> & HeldFeature)
    | Extract<FeatureCapsReservation, { held: false }>
  > {
    return this.prisma.transaction(async (tx) => {
      await tx.execute(
        tx.raw
          .sql`SELECT pg_advisory_xact_lock(hashtext(${params.userId}::text || ${params.feature}::text))`
          .affectedCount()
          .build(),
      );
      const existing = await tx.orm.public.FeatureUsageRecord.where({
        userId: params.userId,
        feature: params.feature,
        requestId: params.requestId,
      }).first();
      if (existing && existing.state !== FeatureUsageState.RELEASED) {
        const abandoned =
          existing.state === FeatureUsageState.RESERVED &&
          existing.leaseExpiresAt !== null &&
          existing.leaseExpiresAt <= new Date();
        if (params.lease === undefined || !abandoned) {
          return { held: true, record: existing, existing: existing.state };
        }
        const record = requireRow(
          await tx.orm.public.FeatureUsageRecord.where({ id: existing.id }).updateFirst({
            ...this.leaseColumns(params.lease),
            reservedAt: new Date(),
          }),
          'FeatureUsageRecord',
        );
        return { held: true, record, existing: null, takenOver: true };
      }
      for (const cap of caps) {
        const used = await this.countHeld(tx.orm.public.FeatureUsageRecord, {
          userId: params.userId,
          feature: params.feature,
          ...cap.where,
        });
        if (used >= cap.limit) {
          return { held: false, used, cap };
        }
      }
      if (existing) {
        const revived = requireRow(
          await tx.orm.public.FeatureUsageRecord.where({ id: existing.id }).updateFirst({
            state: FeatureUsageState.RESERVED,
            planId: params.planId,
            window: params.window,
            periodKey: params.periodKey,
            reservedAt: new Date(),
            releasedAt: null,
            releaseReason: null,
            ...CLEARED_TRY_END,
            ...this.leaseColumns(params.lease),
          }),
          'FeatureUsageRecord',
        );
        return { held: true, record: revived, existing: null };
      }
      const created = await tx.orm.public.FeatureUsageRecord.create({
        userId: params.userId,
        planId: params.planId,
        feature: params.feature,
        window: params.window,
        periodKey: params.periodKey,
        requestId: params.requestId,
        state: FeatureUsageState.RESERVED,
        ...this.leaseColumns(params.lease),
      });
      return { held: true, record: created, existing: null };
    });
  }

  private leaseColumns(lease: HoldLease | undefined): {
    leaseOwner: string | null;
    leaseExpiresAt: Date | null;
  } {
    return { leaseOwner: lease?.owner ?? null, leaseExpiresAt: lease?.expiresAt ?? null };
  }

  /** False once the hold was settled or another run took it over. */
  async renewLease(id: string, lease: HoldLease): Promise<boolean> {
    const count = await this.prisma.orm.public.FeatureUsageRecord.where({
      id,
      state: FeatureUsageState.RESERVED,
      leaseOwner: lease.owner,
    }).updateAndCount({ leaseExpiresAt: lease.expiresAt });
    return count > 0;
  }

  /** Reserved or delivered runs matching one cap's filter. */
  async countWhere(
    where: { userId: string; feature: PlanFeatureKey } & FeatureCap['where'],
  ): Promise<number> {
    return this.countHeld(this.prisma.orm.public.FeatureUsageRecord, where);
  }

  /** Reserved or delivered runs of one user and feature, in the window the filter names. */
  private async countHeld(
    records: PrismaModels['FeatureUsageRecord'],
    { planId, ...filter }: { userId: string; feature: PlanFeatureKey } & FeatureCap['where'],
  ): Promise<number> {
    const matching = records.where(filter);
    const scoped =
      planId === undefined ? matching : matching.where((record) => record.planId.isNotNull());
    const { total } = await scoped
      .where((record) => record.state.in([FeatureUsageState.RESERVED, FeatureUsageState.CONSUMED]))
      .aggregate((agg) => ({ total: agg.count() }));
    return total;
  }

  // Counts what the user has actually spent: reservations in flight plus runs
  // already delivered. A RELEASED row is a failed run and must not count.
  async countActive(params: {
    userId: string;
    feature: PlanFeatureKey;
    periodKey: string;
  }): Promise<number> {
    return this.prisma.orm.public.FeatureUsageRecord.where({
      userId: params.userId,
      feature: params.feature,
      periodKey: params.periodKey,
    })
      .where((record) => record.state.in([FeatureUsageState.RESERVED, FeatureUsageState.CONSUMED]))
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  /** False when the run was no longer held, so nothing was counted. */
  async consume(id: string, { leaseOwner }: HoldSettlement = {}): Promise<boolean> {
    const count = await this.prisma.orm.public.FeatureUsageRecord.where({
      id,
      state: FeatureUsageState.RESERVED,
    })
      .with((query) => (leaseOwner === undefined ? query : query.where({ leaseOwner })))
      .updateAndCount({ state: FeatureUsageState.CONSUMED, consumedAt: new Date() });
    return count > 0;
  }

  /** False when the run was no longer held, so nothing was given back. No `reason`: the run failed. */
  async release(id: string, { reason, code, leaseOwner }: HoldSettlement = {}): Promise<boolean> {
    const releaseCode = code ?? reason ?? null;
    const count = await this.prisma.orm.public.FeatureUsageRecord.where({
      id,
      state: FeatureUsageState.RESERVED,
    })
      .with((query) => (leaseOwner === undefined ? query : query.where({ leaseOwner })))
      .updateAndCount({
        state: FeatureUsageState.RELEASED,
        releasedAt: new Date(),
        releaseReason: releaseReasonOf(reason),
        releaseCode,
        // Our fault: the model tokens of this try are owed back (ADR-319). Settled by FileTryRefundService.
        tryRefundState: fileTryEndVerdict(releaseCode) ? FileTryRefundState.PENDING : null,
      });
    return count > 0;
  }

  /** Frees one user's holds of a feature taken before a moment, never settled, and not leased by a live run. */
  async releaseReservedBefore(params: {
    userId: string;
    feature: PlanFeatureKey;
    reservedBefore: Date;
  }): Promise<number> {
    const result = await this.prisma.orm.public.FeatureUsageRecord.where({
      userId: params.userId,
      feature: params.feature,
      state: FeatureUsageState.RESERVED,
    })
      .where((record) =>
        and(
          record.reservedAt.lt(params.reservedBefore),
          or(record.leaseExpiresAt.isNull(), record.leaseExpiresAt.lt(new Date())),
        ),
      )
      .updateAndCount({
        state: FeatureUsageState.RELEASED,
        releasedAt: new Date(),
        releaseCode: ABANDONED_CODE,
        tryRefundState: FileTryRefundState.PENDING,
      });
    return result;
  }

  /** Every file slot of one chat turn, whatever its state. Operations of other turns never match. */
  async findTurnHolds(userId: string, turn: FileTryTurn): Promise<FeatureUsageRecord[]> {
    const rows = await this.prisma.orm.public.FeatureUsageRecord.where({ userId })
      .where((record) =>
        and(
          record.feature.in([...FILE_ALLOWANCE_FEATURES]),
          record.requestId.like(`${`file:${turn.userMessageId}:`}%`),
          record.requestId.like(`%${`:${String(turn.regenerateCounter)}`}`),
        ),
      )
      .all();
    return rows.filter((row) => {
      const parsed = parseFileHoldKey(row.requestId);
      return (
        parsed?.userMessageId === turn.userMessageId &&
        parsed.regenerateCounter === turn.regenerateCounter
      );
    });
  }

  /** Writes how the refund of a try stands on each of its slots. */
  async setTryRefundState(
    ids: readonly string[],
    state: FileTryRefundState,
    at: Date = new Date(),
  ): Promise<void> {
    await this.prisma.orm.public.FeatureUsageRecord.where((record) =>
      record.id.in([...ids]),
    ).updateAndCount({ tryRefundState: state, tryRefundAt: at });
  }

  /** One more attempt at the refund of these slots, for the sweeper's limit. */
  async countTryRefundAttempt(ids: readonly string[]): Promise<void> {
    await this.prisma.orm.public.FeatureUsageRecord.where((record) =>
      record.id.in([...ids]),
    ).updateAndCount((record, { fns }) => ({
      tryRefundAttempts: fns.add(record.tryRefundAttempts, 1),
    }));
  }

  /**
   * Takes one of the user's refund places since `since` for the slots of one turn (a turn with two files takes one).
   * The count and the mark run under one lock per user, so chats and server copies asking at the same moment cannot
   * all get a place. A place is `tryRefundAt` set on a PENDING or DONE slot; a turn that has one keeps it.
   */
  claimTryRefundPlace(params: {
    userId: string;
    ids: readonly string[];
    since: Date;
    limit: number;
  }): Promise<TryRefundPlace> {
    const ids = [...params.ids];
    const states = [FileTryRefundState.PENDING, FileTryRefundState.DONE];
    return this.prisma.transaction(async (tx) => {
      await tx.execute(
        tx.raw
          .sql`SELECT pg_advisory_xact_lock(hashtextextended(${`file-try-refund:${params.userId}`}, 0))`
          .affectedCount()
          .build(),
      );
      const own = (
        await tx.orm.public.FeatureUsageRecord.where((record) =>
          and(record.id.in(ids), record.tryRefundState.in(states), record.tryRefundAt.isNotNull()),
        ).aggregate((agg) => ({ total: agg.count() }))
      ).total;
      if (own > 0) return 'known';
      const rows = await tx.orm.public.FeatureUsageRecord.where({ userId: params.userId })
        .where((record) =>
          and(
            record.feature.in([...FILE_ALLOWANCE_FEATURES]),
            record.tryRefundState.in(states),
            record.tryRefundAt.gte(params.since),
          ),
        )
        .select('requestId')
        .limit(TURN_COUNT_ROW_LIMIT)
        .all();
      const turns = new Set<string>();
      for (const { requestId } of rows) {
        const turn = parseFileHoldKey(requestId);
        if (turn !== null) turns.add(`${turn.userMessageId}:${String(turn.regenerateCounter)}`);
      }
      if (turns.size >= params.limit) return 'over';
      await tx.orm.public.FeatureUsageRecord.where((record) => record.id.in(ids)).updateAndCount({
        tryRefundState: FileTryRefundState.PENDING,
        tryRefundAt: new Date(),
      });
      return 'claimed';
    });
  }

  /** Failed slots whose model tokens are owed, left alone for the grace time and under the attempt limit. */
  async findPendingTryRefunds(params: {
    releasedBefore: Date;
    maxAttempts: number;
    limit: number;
  }): Promise<FeatureUsageRecord[]> {
    return this.prisma.orm.public.FeatureUsageRecord.where({
      state: FeatureUsageState.RELEASED,
      tryRefundState: FileTryRefundState.PENDING,
    })
      .where((record) =>
        and(
          record.feature.in([...FILE_ALLOWANCE_FEATURES]),
          record.releasedAt.lt(params.releasedBefore),
          record.tryRefundAttempts.lt(params.maxAttempts),
          record.requestId.like('file:%'),
        ),
      )
      .orderBy((record) => record.releasedAt.asc())
      .limit(params.limit)
      .all();
  }

  /**
   * One user's runs of these features that failed since a moment, or were abandoned and freed. A run handed over
   * to another hold or stopped by the user carries a reason and is not one.
   */
  async countReleasedSince(params: {
    userId: string;
    features: readonly PlanFeatureKey[];
    since: Date;
  }): Promise<number> {
    return this.prisma.orm.public.FeatureUsageRecord.where({
      userId: params.userId,
      state: FeatureUsageState.RELEASED,
      releaseReason: null,
    })
      .where((record) =>
        and(record.feature.in([...params.features]), record.releasedAt.gte(params.since)),
      )
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  /** The run reserved under one request id, if any. */
  async findByRequest(params: {
    userId: string;
    feature: PlanFeatureKey;
    requestId: string;
  }): Promise<FeatureUsageRecord | null> {
    return this.prisma.orm.public.FeatureUsageRecord.where({
      userId: params.userId,
      feature: params.feature,
      requestId: params.requestId,
    }).first();
  }

  async findById(id: string): Promise<FeatureUsageRecord | null> {
    return this.prisma.orm.public.FeatureUsageRecord.where({ id }).first();
  }
}
