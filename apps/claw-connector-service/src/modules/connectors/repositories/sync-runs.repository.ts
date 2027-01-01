import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type ModelSyncRun } from '../../../generated/prisma';
import { requireRow } from '@claw/shared-utilities';
import { type CreateSyncRunData } from '../types/connectors.types';

@Injectable()
export class SyncRunsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: CreateSyncRunData): Promise<ModelSyncRun> {
    return this.prisma.orm.public.ModelSyncRun.create(data);
  }

  async update(
    id: string,
    data: Partial<CreateSyncRunData> & { completedAt?: Date },
  ): Promise<ModelSyncRun> {
    return requireRow(
      await this.prisma.orm.public.ModelSyncRun.where({ id }).updateFirst(data),
      'ModelSyncRun',
    );
  }

  async findByConnectorId(connectorId: string, limit: number): Promise<ModelSyncRun[]> {
    return this.prisma.orm.public.ModelSyncRun.where({ connectorId })
      .orderBy((run) => run.startedAt.desc())
      .limit(limit)
      .all();
  }
}
