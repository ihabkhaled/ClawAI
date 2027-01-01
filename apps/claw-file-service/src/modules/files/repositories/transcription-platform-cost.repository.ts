import { Injectable } from '@nestjs/common';
import { param } from '@prisma/orm-postgres/runtime';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type TranscriptionPlatformCostRow } from '../types/transcribe-chunk.types';
import { type TranscriptionCostGroup } from '../types/transcription-cost-report.types';

/** `transcription_platform_costs`: append only, one row for one billed (or possibly billed) call. */
@Injectable()
export class TranscriptionPlatformCostRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(row: TranscriptionPlatformCostRow): Promise<void> {
    await this.prisma.orm.public.TranscriptionPlatformCost.select('id').create(row);
  }

  /**
   * Sums since `since`, one group per UTC day, surface, provider, model, reason and estimate flag:
   * bounded by those, whatever the number of rows. `created_at` is stored as UTC without a zone.
   */
  async summarizeSince(since: Date): Promise<TranscriptionCostGroup[]> {
    return this.prisma.query(
      this.prisma.raw.sql`
        SELECT to_char(created_at, 'YYYY-MM-DD') AS "day",
               surface, provider, model, reason, estimated,
               COUNT(*)::int AS "calls",
               COALESCE(SUM(cost_micro_usd), 0)::bigint AS "costMicroUsd",
               (COUNT(*) FILTER (WHERE cost_micro_usd IS NULL))::int AS "unknownCostCalls",
               COALESCE(SUM(duration_seconds), 0)::int AS "audioSeconds"
          FROM transcription_platform_costs
         WHERE created_at >= ${param(since, { codecId: 'pg/timestamp-date@1' })}
         GROUP BY 1, 2, 3, 4, 5, 6`
        .returnsRow({
          day: 'pg/text@1',
          surface: 'pg/text@1',
          provider: 'pg/text@1',
          model: 'pg/text@1',
          reason: 'pg/text@1',
          estimated: 'pg/bool@1',
          calls: 'pg/int4@1',
          costMicroUsd: 'pg/int8@1',
          unknownCostCalls: 'pg/int4@1',
          audioSeconds: 'pg/int4@1',
        })
        .build(),
    );
  }
}
