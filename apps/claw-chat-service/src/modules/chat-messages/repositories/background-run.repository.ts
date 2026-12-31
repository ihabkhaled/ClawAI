import { and } from '@prisma/orm-postgres/orm-client';
import { Injectable, Logger } from '@nestjs/common';

import type { BackgroundRun } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type { BackgroundRunJournal } from '../types/background-run.types';

/** The lab runs some replica is working on. A row nobody refreshes belongs to a dead process. */
@Injectable()
export class BackgroundRunRepository implements BackgroundRunJournal {
  private readonly logger = new Logger(BackgroundRunRepository.name);

  constructor(private readonly prisma: PrismaService) {}

  async open(runId: string, threadId: string): Promise<boolean> {
    try {
      await this.prisma.orm.public.BackgroundRun.create({
        id: runId,
        threadId,
        heartbeatAt: new Date(),
      });
      return true;
    } catch (error: unknown) {
      this.warn('open', runId, error);
      return false;
    }
  }

  async close(runId: string): Promise<void> {
    try {
      await this.prisma.orm.public.BackgroundRun.where({ id: runId }).deleteAndCount();
    } catch (error: unknown) {
      this.warn('close', runId, error);
    }
  }

  async heartbeat(runIds: string[]): Promise<void> {
    await this.prisma.orm.public.BackgroundRun.where((run) => run.id.in(runIds)).updateAndCount({
      heartbeatAt: new Date(),
    });
  }

  async findStale(before: Date, ownRunIds: string[], take: number): Promise<BackgroundRun[]> {
    return this.prisma.orm.public.BackgroundRun.where((run) =>
      and(run.heartbeatAt.lt(before), run.id.notIn(ownRunIds)),
    )
      .orderBy((run) => run.heartbeatAt.asc())
      .limit(take)
      .all();
  }

  /** True for exactly one of the replicas that found the same stale run. */
  async claimStale(runId: string, before: Date): Promise<boolean> {
    const count = await this.prisma.orm.public.BackgroundRun.where({ id: runId })
      .where((run) => run.heartbeatAt.lt(before))
      .updateAndCount({ heartbeatAt: new Date() });
    return count === 1;
  }

  private warn(action: string, runId: string, error: unknown): void {
    const reason = error instanceof Error ? error.name : 'unknown error';
    this.logger.warn(`${action}: run ${runId} not recorded - ${reason}`);
  }
}
