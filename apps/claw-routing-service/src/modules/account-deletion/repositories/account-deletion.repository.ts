import { Injectable } from '@nestjs/common';
import { or } from '@prisma/orm-postgres/orm-client';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';

@Injectable()
export class AccountDeletionRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Removes one batch of the user's routing decisions together with everything that points at them
   * (outcomes, feedback, replay cases, provider attempts, candidate scores) in one transaction, and
   * returns how many decisions went. A batch that finds nothing returns 0, so the caller stops there
   * and a second run is a no-op. Feedback and outcomes are also matched by the thread of those
   * decisions, because a feedback row can outlive its decision (its link is set to null).
   */
  async deleteDecisionBatch(userId: string, take: number): Promise<number> {
    return this.prisma.transaction(async (tx) => {
      const decisions = await tx.orm.public.RoutingDecision.where({ userId })
        .select('id', 'threadId')
        .orderBy((decision) => decision.id.asc())
        .limit(take)
        .all();
      if (decisions.length === 0) return 0;
      const ids = decisions.map((decision) => decision.id);
      const threadIds = [...new Set(decisions.map((decision) => decision.threadId))];
      await tx.orm.public.ReplayCase.where((caseRow) =>
        caseRow.decisionId.in(ids),
      ).deleteAndCount();
      await tx.orm.public.RoutingFeedbackRecord.where((record) =>
        or(record.routingDecisionId.in(ids), record.threadId.in(threadIds)),
      ).deleteAndCount();
      await tx.orm.public.RoutingOutcomeRecord.where((record) =>
        or(record.routingDecisionId.in(ids), record.threadId.in(threadIds)),
      ).deleteAndCount();
      await tx.orm.public.RouterProviderAttempt.where((attempt) =>
        attempt.decisionId.in(ids),
      ).deleteAndCount();
      await tx.orm.public.RoutingCandidateScore.where((score) =>
        score.decisionId.in(ids),
      ).deleteAndCount();
      const removed = await tx.orm.public.RoutingDecision.where({ userId })
        .where((decision) => decision.id.in(ids))
        .deleteAndCount();
      return removed;
    });
  }

  /**
   * Shared configuration stays, but no longer names the person: a nullable author becomes null, the
   * required one the placeholder.
   */
  async detachUserReferences(userId: string, placeholder: string): Promise<number> {
    const results = [
      await this.prisma.orm.public.ModelCostVersion.where({
        createdByUserId: userId,
      }).updateAndCount({ createdByUserId: null }),
      await this.prisma.orm.public.RouterConfiguration.where({
        publishedBy: userId,
      }).updateAndCount({ publishedBy: null }),
      await this.prisma.orm.public.RouterAdminOverride.where({ setBy: userId }).updateAndCount({
        setBy: placeholder,
      }),
      // An admin who edited a setting: the registry keeps the change, not the account (same end state as auth's
      // ON DELETE SET NULL). The history stays append-only otherwise.
      await this.prisma.orm.public.TunableSettingHistory.where({
        actorUserId: userId,
      }).updateAndCount({ actorUserId: null }),
      await this.prisma.orm.public.TunableSetting.where({ updatedByUserId: userId }).updateAndCount(
        { updatedByUserId: null },
      ),
    ];
    return results.reduce((total, count) => total + count, 0);
  }
}
