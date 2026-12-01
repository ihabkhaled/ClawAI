import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type TranscriptionPlatformCostRow } from '../types/transcribe-chunk.types';
import { type TranscriptionCostGroup } from '../types/transcription-cost-report.types';

/** `transcription_platform_costs`: append only, one row for one billed (or possibly billed) call. */
@Injectable()
export class TranscriptionPlatformCostRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(row: TranscriptionPlatformCostRow): Promise<void> {
    await this.prisma.transcriptionPlatformCost.create({ data: row, select: { id: true } });
  }

  /**
   * Sums since `since`, one group per UTC day, surface, provider, model, reason and estimate flag:
   * bounded by those, whatever the number of rows. `created_at` is stored as UTC without a zone.
   */
  summarizeSince(since: Date): Promise<TranscriptionCostGroup[]> {
    return this.prisma.$queryRaw<TranscriptionCostGroup[]>`
      SELECT to_char(created_at, 'YYYY-MM-DD') AS "day",
             surface, provider, model, reason, estimated,
             COUNT(*)::int AS "calls",
             COALESCE(SUM(cost_micro_usd), 0)::bigint AS "costMicroUsd",
             (COUNT(*) FILTER (WHERE cost_micro_usd IS NULL))::int AS "unknownCostCalls",
             COALESCE(SUM(duration_seconds), 0)::int AS "audioSeconds"
        FROM transcription_platform_costs
       WHERE created_at >= ${since}
       GROUP BY 1, 2, 3, 4, 5, 6`;
  }
}
