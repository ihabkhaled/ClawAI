import { Injectable } from '@nestjs/common';
import { and } from '@prisma/orm-postgres/orm-client';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type PrismaModels } from '../../../generated/prisma/client';
import { USAGE_COUNTED_STATES } from '../constants/usage-ledger-states.constants';
import { type UsageAggregateRow, type UsageWindow } from '../types/usage-attribution.types';
import { toUsageAggregateRow } from '../utilities/usage-aggregate-row.utility';
import { usageSums } from '../utilities/usage-sums.utility';

/**
 * Read-only grouped sums over the weighted-usage ledger for attribution.
 *
 * Every query is scoped by an explicit user id list the service resolved from
 * the caller's own identity or from an organization the caller administers —
 * this repository never widens that scope.
 */
@Injectable()
export class UsageAttributionRepository {
  constructor(private readonly prisma: PrismaService) {}

  async sumByWorkflow(userIds: string[], window: UsageWindow): Promise<UsageAggregateRow[]> {
    const rows = await this.ledger(userIds, window)
      .groupBy('workflow')
      .aggregate((agg) => ({ requests: agg.count(), ...usageSums(agg) }));
    return rows.map((row) => toUsageAggregateRow({ workflow: row.workflow }, row));
  }

  async sumByModel(userIds: string[], window: UsageWindow): Promise<UsageAggregateRow[]> {
    const rows = await this.ledger(userIds, window)
      .groupBy('provider', 'model')
      .aggregate((agg) => ({ requests: agg.count(), ...usageSums(agg) }));
    return rows.map((row) =>
      toUsageAggregateRow({ provider: row.provider, model: row.model }, row),
    );
  }

  async sumByClient(userIds: string[], window: UsageWindow): Promise<UsageAggregateRow[]> {
    const rows = await this.ledger(userIds, window)
      .groupBy('clientKind')
      .aggregate((agg) => ({ requests: agg.count(), ...usageSums(agg) }));
    return rows.map((row) => toUsageAggregateRow({ client: row.clientKind }, row));
  }

  async sumByUser(userIds: string[], window: UsageWindow): Promise<UsageAggregateRow[]> {
    const rows = await this.ledger(userIds, window)
      .groupBy('userId')
      .aggregate((agg) => ({ requests: agg.count(), ...usageSums(agg) }));
    return rows.map((row) => toUsageAggregateRow({ userId: row.userId }, row));
  }

  private ledger(userIds: string[], window: UsageWindow): PrismaModels['WeightedUsageRecord'] {
    return this.prisma.orm.public.WeightedUsageRecord.where((record) =>
      and(
        record.userId.in(userIds),
        record.state.in(USAGE_COUNTED_STATES),
        record.createdAt.gte(window.from),
        record.createdAt.lt(window.to),
      ),
    );
  }
}
