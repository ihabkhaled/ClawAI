import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import {
  type Prisma,
  type ResearchCatalogProbeRun,
  ResearchCatalogProbeRunStatus,
} from '../../../generated/prisma';

@Injectable()
export class CatalogProbeRunRepository {
  private readonly active = [
    ResearchCatalogProbeRunStatus.QUEUED,
    ResearchCatalogProbeRunStatus.RUNNING,
  ];

  constructor(private readonly prisma: PrismaService) {}

  create(data: Prisma.ResearchCatalogProbeRunCreateInput): Promise<ResearchCatalogProbeRun> {
    return this.prisma.researchCatalogProbeRun.create({ data });
  }

  findById(id: string): Promise<ResearchCatalogProbeRun | null> {
    return this.prisma.researchCatalogProbeRun.findUnique({ where: { id } });
  }

  findActive(): Promise<ResearchCatalogProbeRun | null> {
    return this.prisma.researchCatalogProbeRun.findFirst({
      where: { status: { in: this.active } },
      orderBy: { createdAt: 'asc' },
    });
  }

  recent(take: number): Promise<ResearchCatalogProbeRun[]> {
    return this.prisma.researchCatalogProbeRun.findMany({
      orderBy: { createdAt: 'desc' },
      take,
    });
  }

  /** Takes the oldest active run whose lease is free or expired; false when another worker holds it. */
  async claim(id: string, leaseToken: string, now: Date, leaseUntil: Date): Promise<boolean> {
    const result = await this.prisma.researchCatalogProbeRun.updateMany({
      where: {
        id,
        status: { in: this.active },
        OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }],
      },
      data: {
        status: ResearchCatalogProbeRunStatus.RUNNING,
        leaseToken,
        leaseUntil,
        startedAt: now,
      },
    });
    return result.count === 1;
  }

  /** Adds a finished batch to the counters and renews the lease; false when the lease is no longer this worker's. */
  async addProgress(
    id: string,
    leaseToken: string,
    progress: { done: number; readable: number; failed: number },
    leaseUntil: Date,
  ): Promise<boolean> {
    const result = await this.prisma.researchCatalogProbeRun.updateMany({
      where: { id, leaseToken, status: ResearchCatalogProbeRunStatus.RUNNING },
      data: {
        done: { increment: progress.done },
        readable: { increment: progress.readable },
        failed: { increment: progress.failed },
        leaseUntil,
      },
    });
    return result.count === 1;
  }

  async finish(
    id: string,
    leaseToken: string,
    status: ResearchCatalogProbeRunStatus,
    lastError: string | null,
  ): Promise<void> {
    await this.prisma.researchCatalogProbeRun.updateMany({
      where: { id, leaseToken },
      data: { status, lastError, finishedAt: new Date(), leaseToken: null, leaseUntil: null },
    });
  }

  /** A clean shutdown: the run stays RUNNING but free, so the next worker takes it at once. */
  async release(id: string, leaseToken: string): Promise<void> {
    await this.prisma.researchCatalogProbeRun.updateMany({
      where: { id, leaseToken },
      data: { leaseToken: null, leaseUntil: null },
    });
  }

  /** A queued run is cancelled at once; a running one stops after its current batch. */
  async requestCancel(id: string): Promise<ResearchCatalogProbeRun | null> {
    await this.prisma.researchCatalogProbeRun.updateMany({
      where: { id, status: ResearchCatalogProbeRunStatus.QUEUED },
      data: { status: ResearchCatalogProbeRunStatus.CANCELLED, finishedAt: new Date() },
    });
    await this.prisma.researchCatalogProbeRun.updateMany({
      where: { id, status: ResearchCatalogProbeRunStatus.RUNNING },
      data: { cancelRequested: true },
    });
    return this.findById(id);
  }

  async hasNightlyFor(dayKey: string): Promise<boolean> {
    return (await this.prisma.researchCatalogProbeRun.findUnique({ where: { dayKey } })) !== null;
  }
}
