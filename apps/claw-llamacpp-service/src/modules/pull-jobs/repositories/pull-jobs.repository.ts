import { requireRow } from '@claw/shared-utilities';
import { Injectable, Logger } from '@nestjs/common';
import { type PullJob as PrismaPullJobRow } from '../../../generated/prisma';
import type { PrismaModels } from '../../../generated/prisma/client';
import { PullJobPhase, PullJobStatus } from '../../../common/enums';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type PullJob } from '../types/pull-job.types';

@Injectable()
export class PullJobsRepository {
  private readonly logger = new Logger(PullJobsRepository.name);

  constructor(private readonly prisma: PrismaService) {}

  async create(payload: {
    modelId: string;
    totalBytes: bigint;
    totalFiles: number;
    initiatedByUser?: string | null;
  }): Promise<PullJob> {
    this.logger.log(`create: model=${payload.modelId} bytes=${payload.totalBytes}`);
    const row = await this.prisma.orm.public.PullJob.create({
      modelId: payload.modelId,
      status: PullJobStatus.PENDING,
      phase: PullJobPhase.QUEUED,
      totalBytes: payload.totalBytes,
      totalFiles: payload.totalFiles,
      initiatedByUser: payload.initiatedByUser ?? null,
    });
    return this.toDomain(row);
  }

  async findById(id: string): Promise<PullJob | null> {
    const row = await this.prisma.orm.public.PullJob.where({ id }).first();
    return row ? this.toDomain(row) : null;
  }

  async findActiveForModel(modelId: string): Promise<PullJob | null> {
    const row = await this.prisma.orm.public.PullJob.where({ modelId })
      .where((job) =>
        job.status.in([PullJobStatus.PENDING, PullJobStatus.RUNNING, PullJobStatus.INSTALLING]),
      )
      .orderBy((job) => job.startedAt.desc())
      .first();
    return row ? this.toDomain(row) : null;
  }

  async findAllResumable(): Promise<PullJob[]> {
    const rows = await this.prisma.orm.public.PullJob.where((job) =>
      job.status.in([PullJobStatus.PENDING, PullJobStatus.RUNNING, PullJobStatus.INSTALLING]),
    )
      .orderBy((job) => job.startedAt.asc())
      .all();
    return rows.map((row) => this.toDomain(row));
  }

  async list(filters: { status?: PullJobStatus; modelId?: string; limit?: number }): Promise<{
    rows: PullJob[];
    total: number;
  }> {
    const [rows, { total }] = await Promise.all([
      this.filtered(filters)
        .orderBy((job) => job.startedAt.desc())
        .limit(filters.limit ?? 50)
        .all(),
      this.filtered(filters).aggregate((agg) => ({ total: agg.count() })),
    ]);
    return { rows: rows.map((row) => this.toDomain(row)), total };
  }

  async deleteById(id: string): Promise<void> {
    this.logger.log(`deleteById: ${id}`);
    requireRow(await this.prisma.orm.public.PullJob.where({ id }).deleteFirst(), 'PullJob');
  }

  async updateStatus(
    id: string,
    status: PullJobStatus,
    extra?: {
      phase?: PullJobPhase;
      reasonCode?: string;
      errorMessage?: string;
      completedAt?: Date | null;
    },
  ): Promise<void> {
    this.logger.log(
      `updateStatus: ${id} → ${status}${extra?.phase ? ` phase=${extra.phase}` : ''}`,
    );
    requireRow(
      await this.prisma.orm.public.PullJob.where({ id }).updateFirst({
        status,
        ...(extra?.phase !== undefined && { phase: extra.phase }),
        reasonCode: extra?.reasonCode ?? null,
        errorMessage: extra?.errorMessage ?? null,
        completedAt: extra?.completedAt ?? null,
      }),
      'PullJob',
    );
  }

  async updatePhase(
    id: string,
    phase: PullJobPhase,
    installStep: string | null = null,
  ): Promise<void> {
    this.logger.log(`updatePhase: ${id} → ${phase}${installStep ? ` step=${installStep}` : ''}`);
    requireRow(
      await this.prisma.orm.public.PullJob.where({ id }).updateFirst({ phase, installStep }),
      'PullJob',
    );
  }

  async updateProgress(
    id: string,
    payload: { downloadedBytes: bigint; completedFiles: number; currentFile: string | null },
  ): Promise<void> {
    requireRow(
      await this.prisma.orm.public.PullJob.where({ id }).updateFirst({
        downloadedBytes: payload.downloadedBytes,
        completedFiles: payload.completedFiles,
        currentFile: payload.currentFile,
        lastProgressAt: new Date(),
      }),
      'PullJob',
    );
  }

  async incrementRetryAttempts(id: string): Promise<void> {
    requireRow(
      await this.prisma.orm.public.PullJob.where({ id }).updateFirst((job, { fns }) => ({
        retryAttempts: fns.add(job.retryAttempts, 1),
      })),
      'PullJob',
    );
  }

  async incrementInstallAttempts(id: string): Promise<void> {
    requireRow(
      await this.prisma.orm.public.PullJob.where({ id }).updateFirst((job, { fns }) => ({
        installAttempts: fns.add(job.installAttempts, 1),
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

  private filtered({
    status,
    modelId,
  }: {
    status?: PullJobStatus;
    modelId?: string;
  }): PrismaModels['PullJob'] {
    return this.prisma.orm.public.PullJob.where((job) => job.id.isNotNull())
      .with((query) => status !== undefined && query.where((job) => job.status.eq(status)))
      .with(
        (query) =>
          modelId !== undefined && modelId !== '' && query.where((job) => job.modelId.eq(modelId)),
      );
  }

  private toDomain(row: PrismaPullJobRow): PullJob {
    return {
      id: row.id,
      modelId: row.modelId,
      status: row.status as PullJobStatus,
      phase: row.phase as PullJobPhase,
      totalBytes: row.totalBytes,
      downloadedBytes: row.downloadedBytes,
      totalFiles: row.totalFiles,
      completedFiles: row.completedFiles,
      currentFile: row.currentFile,
      installStep: row.installStep,
      installAttempts: row.installAttempts,
      retryAttempts: row.retryAttempts,
      resumedAt: row.resumedAt,
      lastProgressAt: row.lastProgressAt,
      reasonCode: row.reasonCode,
      errorMessage: row.errorMessage,
      startedAt: row.startedAt,
      completedAt: row.completedAt,
      initiatedByUser: row.initiatedByUser,
    };
  }
}
