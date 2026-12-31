import { and } from '@prisma/orm-postgres/orm-client';
import { param } from '@prisma/orm-postgres/runtime';
import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type CreditLedgerEntry, CreditLedgerKind } from '../../../generated/prisma';
import { FREE_ALLOWANCE_LEDGER_REASON_USED_UNCOUNTED } from '../constants/credit-free-allowance.constants';
import { type CreditLedgerPageQuery, type CreditMonthConsumptionRow } from '../types/credit.types';
import { type CreditHoldRow, type CreditSpendRow } from '../types/credit-debit-lookup.types';
import { type CreditRefundableRow } from '../types/credit-job-refund.types';
import { escapeLikePattern } from '../../../common/utilities/like-pattern.utility';

/**
 * Read access to the append-only ledger.
 *
 * There is deliberately no `update` or `delete` here. A correction is a new
 * compensating row, written through `CreditWalletRepository.applyMovements` so
 * it can never land without the matching balance change. Exposing an update
 * from this class would make that guarantee optional.
 */
@Injectable()
export class CreditLedgerRepository {
  private readonly logger = new Logger(CreditLedgerRepository.name);

  constructor(private readonly prisma: PrismaService) {}

  /**
   * One page, newest first, keyset-paginated on `(occurredAt, id)`.
   *
   * Keyset rather than OFFSET because the ledger grows while a user is reading
   * it: an offset page would silently repeat or skip a row every time a request
   * settled mid-scroll, and a customer auditing their own spend is precisely
   * the person who will notice. Takes `limit + 1` so "is there another page" is
   * answered without a second COUNT over a table that grows per request.
   */
  async findPage(query: CreditLedgerPageQuery): Promise<CreditLedgerEntry[]> {
    this.logger.debug(`findPage: user=${query.userId} limit=${query.limit}`);
    const page = this.prisma.orm.public.CreditLedgerEntry.where({ userId: query.userId })
      .orderBy([(entry) => entry.occurredAt.desc(), (entry) => entry.id.desc()])
      .limit(query.limit + 1);
    if (query.cursor === null) {
      return page.all();
    }
    // The keyset is (occurredAt, id), so the cursor row's time is read first; it is left out of the page.
    const after = await this.prisma.orm.public.CreditLedgerEntry.where({ id: query.cursor })
      .select('occurredAt')
      .first();
    return after === null
      ? []
      : page.cursor({ occurredAt: after.occurredAt, id: query.cursor }).all();
  }

  /**
   * The spend attribution recorded when the hold was taken.
   *
   * Read back at settlement because the durable reservation row does not carry
   * a surface, and a CONSUMPTION line with no surface makes "where did my $5
   * go" unanswerable — which becomes a support ticket and then a chargeback.
   * One indexed lookup, and it happens AFTER the user already has their answer.
   */
  async findReservationAttribution(
    reservationId: string,
  ): Promise<{ surface: string | null; workflow: string | null } | null> {
    this.logger.debug(`findReservationAttribution: reservation=${reservationId}`);
    return this.prisma.orm.public.CreditLedgerEntry.where({
      reservationId,
      kind: CreditLedgerKind.RESERVATION,
    })
      .select('surface', 'workflow')
      .first();
  }

  /**
   * Whether a free-allowance call took a slot on the monthly request count, read from its "used"
   * ledger row (a count-waived Thread call is written as UNCOUNTED). A release needs it to give
   * back exactly what was taken (D-L2-04). True when no such row exists: the older behaviour.
   */
  async findFreeAllowanceCountsSlot(reservationId: string): Promise<boolean> {
    this.logger.debug(`findFreeAllowanceCountsSlot: reservation=${reservationId}`);
    const row = await this.prisma.orm.public.CreditLedgerEntry.where({
      reservationId,
      kind: CreditLedgerKind.FREE_ALLOWANCE,
      reason: FREE_ALLOWANCE_LEDGER_REASON_USED_UNCOUNTED,
    })
      .select('id')
      .first();
    return row === null;
  }

  /**
   * Settled spend per calendar month, newest first, for the admin user panel.
   *
   * Raw SQL because the month is not a stored column — `occurred_at` is a
   * timestamp, and the alternative is pulling every CONSUMPTION row for the
   * window across the wire to bucket it in JS. That is fine for a quiet account
   * and ruinous for the heavy one an operator is most likely to be looking at.
   * `to_char` on a `timestamp without time zone` yields the stored instant,
   * which this service writes in UTC, so the key lines up with `utcMonthKey`.
   *
   * Only CONSUMPTION is counted: grants, expiries, top-ups, reservations and
   * admin adjustments all move a wallet without the user having spent anything.
   * The SUM is negated because those rows are stored negative.
   */
  async aggregateMonthlyConsumption(params: {
    userId: string;
    from: Date;
  }): Promise<CreditMonthConsumptionRow[]> {
    this.logger.debug(`aggregateMonthlyConsumption: user=${params.userId}`);
    return this.prisma.query(
      this.prisma.raw.sql`
      SELECT
        to_char(occurred_at, 'YYYY-MM') AS "monthKey",
        (-COALESCE(SUM(amount_micro_usd), 0))::bigint AS "consumedMicroUsd",
        COUNT(*)::bigint AS "entryCount"
      FROM credit_ledger_entries
      WHERE user_id = ${params.userId}
        AND kind = 'CONSUMPTION'::"CreditLedgerKind"
        AND occurred_at >= ${param(params.from, { codecId: 'pg/timestamp-date@1' })}
      GROUP BY 1
      ORDER BY 1 DESC
    `
        .returnsRow({
          monthKey: 'pg/text@1',
          consumedMicroUsd: 'pg/int8@1',
          entryCount: 'pg/int8@1',
        })
        .build(),
    );
  }

  /** The request ids of every hold this user took under ids that begin with a prefix (a file try's calls). */
  async findHoldRequestIdsByPrefix(userId: string, prefix: string, since: Date): Promise<string[]> {
    const rows = await this.prisma.orm.public.CreditLedgerEntry.where({
      userId,
      kind: CreditLedgerKind.RESERVATION,
    })
      .where((entry) =>
        and(entry.occurredAt.gte(since), entry.requestId.like(`${escapeLikePattern(prefix)}%`)),
      )
      .select('requestId')
      .all();
    return [...new Set(rows.flatMap((row) => (row.requestId === null ? [] : [row.requestId])))];
  }

  /** The holds this user's requests took, by their request ids. */
  async findHoldsByRequestIds(
    userId: string,
    requestIds: readonly string[],
    since: Date,
  ): Promise<CreditHoldRow[]> {
    return this.prisma.orm.public.CreditLedgerEntry.where({
      userId,
      kind: CreditLedgerKind.RESERVATION,
    })
      .where((entry) => and(entry.occurredAt.gte(since), entry.requestId.in([...requestIds])))
      .select('requestId', 'reservationId')
      .all();
  }

  /** What was settled under those holds: the spend, and a refund of it. */
  async findSpendByReservationIds(
    userId: string,
    reservationIds: readonly string[],
    since: Date,
  ): Promise<CreditSpendRow[]> {
    return this.prisma.orm.public.CreditLedgerEntry.where({ userId })
      .where((entry) =>
        and(
          entry.occurredAt.gte(since),
          entry.kind.in([
            CreditLedgerKind.CONSUMPTION,
            CreditLedgerKind.PROVIDER_FAILURE_REFUND,
            CreditLedgerKind.BUDGET_REFUND,
          ]),
          entry.reservationId.in([...reservationIds]),
        ),
      )
      .select('reservationId', 'amountMicroUsd')
      .all();
  }

  /** Every row of those holds: what is still open, what was spent and what was already returned. */
  async findRowsByReservationIds(
    userId: string,
    reservationIds: readonly string[],
    since: Date,
  ): Promise<CreditRefundableRow[]> {
    return this.prisma.orm.public.CreditLedgerEntry.where({ userId })
      .where((entry) =>
        and(entry.occurredAt.gte(since), entry.reservationId.in([...reservationIds])),
      )
      .select(
        'reservationId',
        'kind',
        'grantDeltaMicroUsd',
        'purchasedDeltaMicroUsd',
        'sourceEventId',
      )
      .all();
  }

  async findByReservationId(reservationId: string): Promise<CreditLedgerEntry[]> {
    this.logger.debug(`findByReservationId: reservation=${reservationId}`);
    return this.prisma.orm.public.CreditLedgerEntry.where({ reservationId })
      .orderBy((entry) => entry.occurredAt.asc())
      .all();
  }
}
