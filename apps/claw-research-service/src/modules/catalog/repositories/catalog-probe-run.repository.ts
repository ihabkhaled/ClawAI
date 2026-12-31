import { and, or } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  type ResearchCatalogProbeRun,
  type ResearchCatalogProbeRunCreateInput,
  ResearchCatalogProbeRunStatus,
} from '../../../generated/prisma';

@Injectable()
export class CatalogProbeRunRepository {
  private readonly active = [
    ResearchCatalogProbeRunStatus.QUEUED,
    ResearchCatalogProbeRunStatus.RUNNING,
  ];

  constructor(private readonly prisma: PrismaService) {}

  create(data: ResearchCatalogProbeRunCreateInput): Promise<ResearchCatalogProbeRun> {
    return this.prisma.orm.public.ResearchCatalogProbeRun.create(data);
  }

  findById(id: string): Promise<ResearchCatalogProbeRun | null> {
    return this.prisma.orm.public.ResearchCatalogProbeRun.where({ id }).first();
  }

  findActive(): Promise<ResearchCatalogProbeRun | null> {
    return this.prisma.orm.public.ResearchCatalogProbeRun.where((run) => run.status.in(this.active))
      .orderBy((run) => run.createdAt.asc())
      .first();
  }

  async recent(take: number): Promise<ResearchCatalogProbeRun[]> {
    return this.prisma.orm.public.ResearchCatalogProbeRun.orderBy((run) => run.createdAt.desc())
      .limit(take)
      .all();
  }

  /** Takes the oldest active run whose lease is free or expired; false when another worker holds it. */
  async claim(id: string, leaseToken: string, now: Date, leaseUntil: Date): Promise<boolean> {
    const result = await this.prisma.orm.public.ResearchCatalogProbeRun.where({ id })
      .where((run) =>
        and(run.status.in(this.active), or(run.leaseUntil.isNull(), run.leaseUntil.lt(now))),
      )
      .updateAndCount({
        status: ResearchCatalogProbeRunStatus.RUNNING,
        leaseToken,
        leaseUntil,
        startedAt: now,
      });
    return result === 1;
  }

  /** Adds a finished batch to the counters and renews the lease; false when the lease is no longer this worker's. */
  async addProgress(
    id: string,
    leaseToken: string,
    progress: { done: number; readable: number; failed: number },
    leaseUntil: Date,
  ): Promise<boolean> {
    const result = await this.prisma.orm.public.ResearchCatalogProbeRun.where({
      id,
      leaseToken,
      status: ResearchCatalogProbeRunStatus.RUNNING,
    }).updateAndCount((run, { fns }) => ({
      done: fns.raw`${run.done} + ${progress.done}`.returns('pg/int4@1'),
      readable: fns.raw`${run.readable} + ${progress.readable}`.returns('pg/int4@1'),
      failed: fns.raw`${run.failed} + ${progress.failed}`.returns('pg/int4@1'),
      leaseUntil,
    }));
    return result === 1;
  }

  async finish(
    id: string,
    leaseToken: string,
    status: ResearchCatalogProbeRunStatus,
    lastError: string | null,
  ): Promise<void> {
    await this.prisma.orm.public.ResearchCatalogProbeRun.where({ id, leaseToken }).updateAndCount({
      status,
      lastError,
      finishedAt: new Date(),
      leaseToken: null,
      leaseUntil: null,
    });
  }

  /** A clean shutdown: the run stays RUNNING but free, so the next worker takes it at once. */
  async release(id: string, leaseToken: string): Promise<void> {
    await this.prisma.orm.public.ResearchCatalogProbeRun.where({ id, leaseToken }).updateAndCount({
      leaseToken: null,
      leaseUntil: null,
    });
  }

  /** A queued run is cancelled at once; a running one stops after its current batch. */
  async requestCancel(id: string): Promise<ResearchCatalogProbeRun | null> {
    await this.prisma.orm.public.ResearchCatalogProbeRun.where({
      id,
      status: ResearchCatalogProbeRunStatus.QUEUED,
    }).updateAndCount({ status: ResearchCatalogProbeRunStatus.CANCELLED, finishedAt: new Date() });
    await this.prisma.orm.public.ResearchCatalogProbeRun.where({
      id,
      status: ResearchCatalogProbeRunStatus.RUNNING,
    }).updateAndCount({ cancelRequested: true });
    return this.findById(id);
  }

  async hasNightlyFor(dayKey: string): Promise<boolean> {
    return (
      (await this.prisma.orm.public.ResearchCatalogProbeRun.where({ dayKey }).first()) !== null
    );
  }
}
