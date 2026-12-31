import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type PullJob, type PullJobStatus } from '../../../generated/prisma';
import { type CreatePullJobData, type UpdatePullJobData } from '../types/ollama.types';

@Injectable()
export class PullJobsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: CreatePullJobData): Promise<PullJob> {
    return this.prisma.orm.public.PullJob.create(data);
  }

  async findById(id: string): Promise<PullJob | null> {
    return this.prisma.orm.public.PullJob.where({ id }).first();
  }

  async update(id: string, data: UpdatePullJobData): Promise<PullJob> {
    return this.prisma.orm.public.PullJob.where({ id })
      .updateFirst(data)
      .then((row) => requireRow(row, 'PullJob'));
  }

  async findRecent(limit: number): Promise<PullJob[]> {
    return this.prisma.orm.public.PullJob.orderBy((job) => job.startedAt.desc())
      .limit(limit)
      .all();
  }

  async findByModelAndStatus(modelName: string, status: PullJobStatus): Promise<PullJob | null> {
    return this.prisma.orm.public.PullJob.where({ modelName, status })
      .orderBy((job) => job.startedAt.desc())
      .first();
  }

  async findActiveByModelName(modelName: string): Promise<PullJob | null> {
    return this.prisma.orm.public.PullJob.where({ modelName })
      .where((job) => job.status.in(['PENDING', 'IN_PROGRESS', 'INSTALLING']))
      .orderBy((job) => job.startedAt.desc())
      .first();
  }

  async findAllResumable(): Promise<PullJob[]> {
    return this.prisma.orm.public.PullJob.where((job) =>
      job.status.in(['PENDING', 'IN_PROGRESS', 'INSTALLING']),
    )
      .orderBy((job) => job.startedAt.asc())
      .all();
  }

  async deleteByModelName(modelName: string): Promise<number> {
    const result = await this.prisma.orm.public.PullJob.where({ modelName }).deleteAndCount();
    return result;
  }

  async deleteOlderByModelName(modelName: string, keepJobId: string): Promise<number> {
    const result = await this.prisma.orm.public.PullJob.where({ modelName })
      .where((job) => job.id.neq(keepJobId))
      .deleteAndCount();
    return result;
  }

  async findLatestByModelName(modelName: string): Promise<PullJob | null> {
    return this.prisma.orm.public.PullJob.where({ modelName })
      .orderBy((job) => job.startedAt.desc())
      .first();
  }

  async incrementRetryAttempts(id: string): Promise<void> {
    requireRow(
      await this.prisma.orm.public.PullJob.where({ id }).updateFirst((job, { fns }) => ({
        retryAttempts: fns.raw`${job.retryAttempts} + ${1}`.returns('pg/int4@1'),
      })),
      'PullJob',
    );
  }

  async incrementInstallAttempts(id: string): Promise<void> {
    requireRow(
      await this.prisma.orm.public.PullJob.where({ id }).updateFirst((job, { fns }) => ({
        installAttempts: fns.raw`${job.installAttempts} + ${1}`.returns('pg/int4@1'),
      })),
      'PullJob',
    );
  }

  async markResumed(id: string): Promise<void> {
    requireRow(
      await this.prisma.orm.public.PullJob.where({ id }).updateFirst({ resumedAt: new Date() }),
      'PullJob',
    );
  }
}
