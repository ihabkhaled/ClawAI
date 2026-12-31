import { Injectable } from '@nestjs/common';
import { optionalFilters } from '@prisma/orm-postgres/orm-client';
import { type RoutingDecision, RoutingMode } from '../../../generated/prisma';
import type { PrismaModels } from '../../../generated/prisma/client';
import type { InputJsonValue } from '../../../common/types/database-json.types';
import { withDecimals } from '../../../common/utilities/decimal.utility';
import { DECISION_DECIMAL_FIELDS } from '../constants/routing-decimal-columns.constants';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type CreateDecisionData, type RoutingDecisionWithOutcomes } from '../types/routing.types';
import { type ReplayFilters } from '../types/replay.types';
import { type RawRecoveryData } from '../types/recovery.types';

@Injectable()
export class RoutingDecisionsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: CreateDecisionData): Promise<RoutingDecision> {
    return this.prisma.orm.public.RoutingDecision.create(
      withDecimals({ ...data, confidence: data.confidence ?? null }, DECISION_DECIMAL_FIELDS),
    );
  }

  async findById(id: string): Promise<RoutingDecision | null> {
    return this.prisma.orm.public.RoutingDecision.where({ id }).first();
  }

  // Phase 2 shadow update — patches the JSON column after the analyzer
  // finishes async. Uses messageId because the routing decision row may
  // not be createdyet when the analyzer finishes (race-safe).
  async updateSemanticAnalysisByMessageId(
    messageId: string,
    payload: InputJsonValue,
  ): Promise<void> {
    await this.prisma.orm.public.RoutingDecision.where({ messageId }).updateAndCount({
      semanticAnalysis: payload,
    });
  }

  // Phase 4 shadow update — same pattern as Phase 2 but for the
  // AIRoutePlannerManager output.
  async updateAiRoutePlanByMessageId(messageId: string, payload: InputJsonValue): Promise<void> {
    await this.prisma.orm.public.RoutingDecision.where({ messageId }).updateAndCount({
      aiRoutePlan: payload,
    });
  }

  // Phase 4 helper — the planner shadow needs to read the analyzer
  // output (chained shadow) so we fetch the most recent decision row
  // for this messageId. Returns null when no row exists yet.
  async findFirstByMessageId(messageId: string): Promise<RoutingDecision | null> {
    return this.prisma.orm.public.RoutingDecision.where({ messageId })
      .orderBy((decision) => decision.createdAt.desc())
      .first();
  }

  async findByThreadId(threadId: string, page: number, limit: number): Promise<RoutingDecision[]> {
    const skip = (page - 1) * limit;
    return this.prisma.orm.public.RoutingDecision.where({ threadId })
      .orderBy((decision) => decision.createdAt.desc())
      .offset(skip)
      .limit(limit)
      .all();
  }

  async countByThreadId(threadId: string): Promise<number> {
    return this.prisma.orm.public.RoutingDecision.where({ threadId })
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  async findRecent(filters: ReplayFilters): Promise<RoutingDecision[]> {
    return this.recent(filters)
      .orderBy((decision) => decision.createdAt.desc())
      .limit(filters.limit ?? 50)
      .all();
  }

  /** Single decision plus its judge/critic outcome, for shadow-evaluation quality signals. */
  async findByIdWithOutcome(id: string): Promise<RoutingDecisionWithOutcomes | null> {
    return this.prisma.orm.public.RoutingDecision.where({ id }).include('outcomes').first();
  }

  /** Same filters as findRecent, with the judge/critic outcome included for each row. */
  async findRecentWithOutcomes(filters: ReplayFilters): Promise<RoutingDecisionWithOutcomes[]> {
    return this.recent(filters)
      .include('outcomes')
      .orderBy((decision) => decision.createdAt.desc())
      .limit(filters.limit ?? 50)
      .all();
  }

  private recent(filters: ReplayFilters): PrismaModels['RoutingDecision'] {
    const { threadId, routingMode, startDate, endDate } = filters;
    const isKnownMode = Object.values(RoutingMode).includes(routingMode as RoutingMode);
    return this.prisma.orm.public.RoutingDecision.with(
      optionalFilters({
        threadId: threadId === '' ? undefined : threadId,
        routingMode: isKnownMode ? (routingMode as RoutingMode) : undefined,
      }),
    )
      .with((query) =>
        startDate ? query.where((decision) => decision.createdAt.gte(new Date(startDate))) : query,
      )
      .with((query) =>
        endDate ? query.where((decision) => decision.createdAt.lte(new Date(endDate))) : query,
      );
  }

  async findInWindow(windowDays: number): Promise<RoutingDecision[]> {
    const since = new Date(Date.now() - windowDays * 86_400_000);
    return this.prisma.orm.public.RoutingDecision.where((decision) => decision.createdAt.gte(since))
      .orderBy((decision) => decision.createdAt.desc())
      .all();
  }

  async getRecoveryStats(limit: number): Promise<RawRecoveryData> {
    const fallbacks = this.prisma.orm.public.RoutingDecision.where((decision) =>
      decision.fallbackProvider.isNotNull(),
    );

    const [total, withFallback, grouped, recent] = await Promise.all([
      this.prisma.orm.public.RoutingDecision.aggregate((agg) => ({ total: agg.count() })).then(
        (result) => result.total,
      ),
      fallbacks.aggregate((agg) => ({ total: agg.count() })).then((result) => result.total),
      fallbacks.groupBy('selectedProvider').aggregate((agg) => ({ count: agg.count() })),
      fallbacks
        .select(
          'id',
          'createdAt',
          'selectedProvider',
          'selectedModel',
          'fallbackProvider',
          'fallbackModel',
          'routingMode',
        )
        .orderBy((decision) => decision.createdAt.desc())
        .limit(limit)
        .all(),
    ]);
    const providerCounts = grouped.map(({ selectedProvider, count }) => ({
      selectedProvider,
      _count: { selectedProvider: count },
    }));

    return { total, withFallback, providerCounts, recent };
  }
}
