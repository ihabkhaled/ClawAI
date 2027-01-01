import { requireRow } from '@claw/shared-utilities';
import { Injectable, Logger } from '@nestjs/common';
import { type DomainTag } from '../../../generated/prisma';
import { toDecimal } from '../../../common/utilities/decimal.utility';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  type LearnedScoreCounterField,
  type LearnedScoreRecord,
} from '../types/learning-loop.types';
import { mapPrismaLearnedScoreRow } from '../utilities/learned-score-row.utility';

@Injectable()
export class LearnedScoreRepository {
  private readonly logger = new Logger(LearnedScoreRepository.name);

  constructor(private readonly prisma: PrismaService) {}

  async findByKey(
    profileKey: string,
    domain: DomainTag,
    taskFamily: string,
  ): Promise<LearnedScoreRecord | null> {
    const row = await this.prisma.orm.public.RouterLearnedScore.where({
      profileKey,
      domain,
      taskFamily,
    }).first();
    return row === null ? null : mapPrismaLearnedScoreRow(row);
  }

  async listForProfile(profileKey: string): Promise<LearnedScoreRecord[]> {
    const rows = await this.prisma.orm.public.RouterLearnedScore.where({ profileKey })
      .orderBy((score) => score.domain.asc())
      .all();
    return rows.map(mapPrismaLearnedScoreRow);
  }

  async upsert(input: {
    profileKey: string;
    domain: DomainTag;
    taskFamily: string;
    successRate: number;
    counterField: LearnedScoreCounterField;
  }): Promise<LearnedScoreRecord> {
    this.logger.log(
      `upsert profileKey=${input.profileKey} domain=${input.domain} task=${input.taskFamily} field=${input.counterField}`,
    );
    const key = {
      profileKey: input.profileKey,
      domain: input.domain,
      taskFamily: input.taskFamily,
    };
    const successRate = toDecimal(input.successRate);
    // Insert first, then count atomically: the counters are never read back and rewritten.
    const row = await this.prisma.transaction(async (tx) => {
      const [created] = await tx.orm.public.RouterLearnedScore.createAll(
        [
          {
            ...key,
            successRate,
            [input.counterField]: 1,
            totalRoutes: 1,
            lastUpdatedAt: new Date(),
          },
        ],
        { onConflict: 'skip' },
      );
      if (created !== undefined) {
        return created;
      }
      // Every counter is named (a computed key cannot be typed); all but one add zero.
      const step = (field: LearnedScoreCounterField): number =>
        field === input.counterField ? 1 : 0;
      return requireRow(
        await tx.orm.public.RouterLearnedScore.where(key).updateFirst((score, { fns }) => ({
          successRate,
          feedbackPositive: fns.add(score.feedbackPositive, step('feedbackPositive')),
          feedbackNegative: fns.add(score.feedbackNegative, step('feedbackNegative')),
          judgeVerified: fns.add(score.judgeVerified, step('judgeVerified')),
          judgeRevised: fns.add(score.judgeRevised, step('judgeRevised')),
          judgeEscalated: fns.add(score.judgeEscalated, step('judgeEscalated')),
          fallbackTriggered: fns.add(score.fallbackTriggered, step('fallbackTriggered')),
          totalRoutes: fns.add(score.totalRoutes, 1),
          lastUpdatedAt: new Date(),
        })),
        'RouterLearnedScore',
      );
    });
    return mapPrismaLearnedScoreRow(row);
  }
}
