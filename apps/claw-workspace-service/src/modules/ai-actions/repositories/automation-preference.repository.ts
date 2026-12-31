import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { InputJsonValue } from '../../../common/types/database-json.types';
import type {
  UserAutomationPreference,
  UserAutomationPreferenceCreateInput,
} from '../../../generated/prisma';

@Injectable()
export class AutomationPreferenceRepository {
  constructor(private readonly prisma: PrismaService) {}

  async listByUser(userId: string): Promise<UserAutomationPreference[]> {
    return this.prisma.orm.public.UserAutomationPreference.where({ userId })
      .orderBy((preference) => preference.actionKind.asc())
      .all();
  }

  async findOne(userId: string, actionKind: string): Promise<UserAutomationPreference | null> {
    return this.prisma.orm.public.UserAutomationPreference.where({ userId, actionKind }).first();
  }

  /**
   * Stream 32/12.6 — count auto-suggested approval-queue rows created TODAY
   * (UTC) for a (user, actionKind). Used by AiActionApprovalManager to enforce
   * the user's `perDayBudget` cap before enqueueing a new suggestion.
   */
  async countTodayForBudget(userId: string, actionKind: string): Promise<number> {
    const startOfTodayUtc = new Date();
    startOfTodayUtc.setUTCHours(0, 0, 0, 0);
    return this.prisma.orm.public.AiActionApprovalQueue.where({ userId, actionKind })
      .where((queue) => queue.createdAt.gte(startOfTodayUtc))
      .aggregate((agg) => ({ total: agg.count() }))
      .then(({ total }) => total);
  }

  async upsert(
    userId: string,
    actionKind: string,
    data: Partial<UserAutomationPreferenceCreateInput>,
  ): Promise<UserAutomationPreference> {
    return this.prisma.orm.public.UserAutomationPreference.upsert({
      create: {
        userId,
        actionKind,
        isEnabled: typeof data.isEnabled === 'boolean' ? data.isEnabled : true,
        autoApproveBelowRiskScore:
          typeof data.autoApproveBelowRiskScore === 'number'
            ? data.autoApproveBelowRiskScore
            : null,
        perDayBudget: typeof data.perDayBudget === 'number' ? data.perDayBudget : null,
        providers: (data.providers as InputJsonValue | undefined) ?? ([] as InputJsonValue),
      },
      update: data,
      conflictOn: ['userId', 'actionKind'],
    });
  }
}
