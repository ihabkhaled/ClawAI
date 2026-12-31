import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { InputJsonValue } from '../../../common/types/database-json.types';
import type {
  DigestScope,
  DigestSnapshot,
  UserDigestPreference,
  UserDigestPreferenceCreateInput,
} from '../../../generated/prisma';

@Injectable()
export class DigestRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findToday(userId: string, scope: DigestScope, date: Date): Promise<DigestSnapshot | null> {
    return this.prisma.orm.public.DigestSnapshot.where({
      userId,
      scope,
      snapshotDate: this.toDay(date),
    }).first();
  }

  async listForUser(userId: string, scope: DigestScope, limit: number): Promise<DigestSnapshot[]> {
    return this.prisma.orm.public.DigestSnapshot.where({ userId, scope })
      .orderBy((snapshot) => snapshot.snapshotDate.desc())
      .limit(Math.min(100, Math.max(1, limit)))
      .all();
  }

  async upsert(input: {
    userId: string;
    scope: DigestScope;
    snapshotDate: Date;
    sections: InputJsonValue;
    actionItemSuggestionIds: InputJsonValue;
    modelUsed: string;
    durationMs: number;
    errorMessage: string | null;
  }): Promise<DigestSnapshot> {
    return this.prisma.orm.public.DigestSnapshot.upsert({
      create: {
        userId: input.userId,
        scope: input.scope,
        snapshotDate: this.toDay(input.snapshotDate),
        sections: input.sections,
        actionItemSuggestionIds: input.actionItemSuggestionIds,
        modelUsed: input.modelUsed,
        durationMs: input.durationMs,
        errorMessage: input.errorMessage,
      },
      update: {
        sections: input.sections,
        actionItemSuggestionIds: input.actionItemSuggestionIds,
        modelUsed: input.modelUsed,
        durationMs: input.durationMs,
        errorMessage: input.errorMessage,
        generatedAt: new Date(),
      },
      conflictOn: ['userId', 'scope', 'snapshotDate'],
    });
  }

  async findPreferenceByUserId(userId: string): Promise<UserDigestPreference | null> {
    return this.prisma.orm.public.UserDigestPreference.where({ userId }).first();
  }

  async linkActionItemSuggestions(snapshotId: string, queueIds: string[]): Promise<void> {
    requireRow(
      await this.prisma.orm.public.DigestSnapshot.where({ id: snapshotId }).updateFirst({
        actionItemSuggestionIds: queueIds as InputJsonValue,
      }),
      'DigestSnapshot',
    );
  }

  async upsertPreference(
    userId: string,
    data: Partial<UserDigestPreferenceCreateInput>,
  ): Promise<UserDigestPreference> {
    return this.prisma.orm.public.UserDigestPreference.upsert({
      create: {
        userId,
        dailyEnabled: typeof data.dailyEnabled === 'boolean' ? data.dailyEnabled : true,
        weeklyEnabled: typeof data.weeklyEnabled === 'boolean' ? data.weeklyEnabled : true,
        dailyHourLocal: typeof data.dailyHourLocal === 'number' ? data.dailyHourLocal : 8,
        weeklyDayOfWeek: typeof data.weeklyDayOfWeek === 'number' ? data.weeklyDayOfWeek : 5,
        weeklyHourLocal: typeof data.weeklyHourLocal === 'number' ? data.weeklyHourLocal : 8,
        timezone: typeof data.timezone === 'string' ? data.timezone : 'UTC',
        providers: (data.providers as InputJsonValue | undefined) ?? ([] as InputJsonValue),
      },
      update: data,
      conflictOn: ['userId'],
    });
  }

  // The column is a calendar date: the UTC day of the moment.
  private toDay(date: Date): string {
    return date.toISOString().slice(0, 10);
  }
}
