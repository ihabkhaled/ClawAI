import { Injectable } from '@nestjs/common';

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
    return this.prisma.$transaction(async (tx) => {
      const decisions = await tx.routingDecision.findMany({
        where: { userId },
        select: { id: true, threadId: true },
        orderBy: { id: 'asc' },
        take,
      });
      if (decisions.length === 0) return 0;
      const ids = decisions.map((decision) => decision.id);
      const threadIds = [...new Set(decisions.map((decision) => decision.threadId))];
      const dependents = {
        OR: [{ routingDecisionId: { in: ids } }, { threadId: { in: threadIds } }],
      };
      await tx.replayCase.deleteMany({ where: { decisionId: { in: ids } } });
      await tx.routingFeedbackRecord.deleteMany({ where: dependents });
      await tx.routingOutcomeRecord.deleteMany({ where: dependents });
      await tx.routerProviderAttempt.deleteMany({ where: { decisionId: { in: ids } } });
      await tx.routingCandidateScore.deleteMany({ where: { decisionId: { in: ids } } });
      const removed = await tx.routingDecision.deleteMany({ where: { id: { in: ids }, userId } });
      return removed.count;
    });
  }

  /**
   * Shared configuration stays, but no longer names the person: a nullable author becomes null, the
   * required one the placeholder.
   */
  async detachUserReferences(userId: string, placeholder: string): Promise<number> {
    const results = [
      await this.prisma.modelCostVersion.updateMany({
        where: { createdByUserId: userId },
        data: { createdByUserId: null },
      }),
      await this.prisma.routerConfiguration.updateMany({
        where: { publishedBy: userId },
        data: { publishedBy: null },
      }),
      await this.prisma.routerAdminOverride.updateMany({
        where: { setBy: userId },
        data: { setBy: placeholder },
      }),
      // An admin who edited a setting: the registry keeps the change, not the account (same end state as auth's
      // ON DELETE SET NULL). The history stays append-only otherwise.
      await this.prisma.tunableSettingHistory.updateMany({
        where: { actorUserId: userId },
        data: { actorUserId: null },
      }),
      await this.prisma.tunableSetting.updateMany({
        where: { updatedByUserId: userId },
        data: { updatedByUserId: null },
      }),
    ];
    return results.reduce((total, result) => total + result.count, 0);
  }
}
