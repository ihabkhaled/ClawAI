import { optionalFilters } from '@prisma/orm-postgres/orm-client';
import { param } from '@prisma/orm-postgres/runtime';
import { requireRow } from '@claw/shared-utilities';
import { Injectable, Logger } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  SUGGESTION_LOOKBACK_DAYS,
  SUGGESTION_PENDING_TTL_DAYS,
} from '../constants/suggestion.constants';
import type { AgentSuggestionUpsertData, SuggestionGroupCount } from '../types/suggestion.types';
import type { AgentSuggestion, AgentSuggestionStatus } from '../../../generated/prisma';

/**
 * V2 Stream 05 — repository for AgentSuggestion + scanning helper for
 * raw activity counts. Pure data access; AgentSuggestionManager owns
 * the business logic.
 */
@Injectable()
export class AgentSuggestionRepository {
  private readonly logger = new Logger(AgentSuggestionRepository.name);

  constructor(private readonly prisma: PrismaService) {}

  async upsertPending(
    userId: string,
    kind: string,
    data: AgentSuggestionUpsertData,
  ): Promise<AgentSuggestion> {
    this.logger.debug(`upsertPending: userId=${userId} kind=${kind}`);
    const { suggestedRecipeDsl, ...fields } = data;
    return this.prisma.transaction(async (tx) => {
      const row = await tx.orm.public.AgentSuggestion.upsert({
        create: { ...data, userId, kind, status: 'PENDING' },
        update: {
          summary: fields.summary,
          occurrencesLast7d: fields.occurrencesLast7d,
          sourceActivityIds: fields.sourceActivityIds,
          ...(suggestedRecipeDsl === null ? {} : { suggestedRecipeDsl }),
        },
        conflictOn: ['userId', 'kind', 'status'],
      });
      if (suggestedRecipeDsl !== null) return row;
      // "No recipe" is stored as JSON null, not SQL NULL.
      return requireRow(
        await tx.orm.public.AgentSuggestion.where({ id: row.id }).updateFirst((_, { fns }) => ({
          suggestedRecipeDsl: fns.raw`'null'::jsonb`.returns('pg/jsonb@1'),
        })),
        'AgentSuggestion',
      );
    });
  }

  async listForUser(
    userId: string,
    status: AgentSuggestionStatus | undefined,
    page: number,
    pageSize: number,
  ): Promise<{ data: AgentSuggestion[]; total: number }> {
    const matching = this.prisma.orm.public.AgentSuggestion.where({ userId }).with(
      optionalFilters({ status }),
    );
    const [data, count] = await Promise.all([
      matching
        .orderBy((suggestion) => suggestion.createdAt.desc())
        .offset((page - 1) * pageSize)
        .limit(pageSize)
        .all(),
      matching.aggregate((agg) => ({ total: agg.count() })),
    ]);
    return { data, total: count.total };
  }

  async findByIdForUser(id: string, userId: string): Promise<AgentSuggestion | null> {
    return this.prisma.orm.public.AgentSuggestion.where({ id, userId }).first();
  }

  async setStatus(
    id: string,
    userId: string,
    status: AgentSuggestionStatus,
  ): Promise<AgentSuggestion> {
    this.logger.log(`setStatus: id=${id} userId=${userId} status=${status}`);
    return this.prisma.orm.public.AgentSuggestion.where({ id })
      .updateFirst({ status, reviewedAt: new Date(), reviewedByUserId: userId })
      .then((row) => requireRow(row, 'AgentSuggestion'));
  }

  /**
   * Sweep PENDING rows older than SUGGESTION_PENDING_TTL_DAYS → EXPIRED.
   * Returns the number of rows updated.
   */
  async sweepExpired(): Promise<number> {
    const cutoff = new Date(Date.now() - SUGGESTION_PENDING_TTL_DAYS * 24 * 60 * 60 * 1000);
    const result = await this.prisma.orm.public.AgentSuggestion.where({ status: 'PENDING' })
      .where((suggestion) => suggestion.createdAt.lt(cutoff))
      .updateAndCount({ status: 'EXPIRED', reviewedAt: new Date() });
    this.logger.log(`sweepExpired: ${String(result)} PENDING → EXPIRED`);
    return result;
  }

  /**
   * Group activity_memory_entries by (userId, kind) over the rolling
   * SUGGESTION_LOOKBACK_DAYS window. Raw SQL — Prisma's groupBy can't
   * project a Json[] of sample ids cheaply.
   */
  async scanActivityGroups(): Promise<SuggestionGroupCount[]> {
    const cutoff = new Date(Date.now() - SUGGESTION_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
    // ARRAY_AGG with LIMIT-style — Postgres lets us slice via a subquery.
    // We bound the sample to 50 ids per group server-side.
    const rows = await this.prisma.query(
      this.prisma.raw.sql`
        SELECT
          "userId",
          "kind",
          COUNT(*)::int AS occurrences,
          to_jsonb((ARRAY_AGG("id" ORDER BY "occurredAt" DESC))[1:50]) AS sample_ids,
          (ARRAY_AGG("summary" ORDER BY "occurredAt" DESC))[1] AS latest_summary
        FROM "activity_memory_entries"
        WHERE "occurredAt" >= ${param(cutoff, { codecId: 'pg/timestamp-date@1' })}
        GROUP BY "userId", "kind"
        HAVING COUNT(*) >= 1
      `
        .returnsRow({
          userId: 'pg/text@1',
          kind: 'pg/text@1',
          occurrences: 'pg/int4@1',
          sample_ids: 'pg/jsonb@1',
          latest_summary: 'pg/text@1',
        })
        .build(),
    );
    return rows.map((r) => ({
      userId: r.userId,
      kind: r.kind,
      occurrences: r.occurrences,
      sampleIds: r.sample_ids as string[],
      latestSummary: r.latest_summary,
    }));
  }
}
