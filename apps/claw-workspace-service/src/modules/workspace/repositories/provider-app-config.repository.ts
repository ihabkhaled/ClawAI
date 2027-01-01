import { optionalFilters } from '@prisma/orm-postgres/orm-client';
import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  WorkspaceProvider,
  WorkspaceProviderAppConfig,
  WorkspaceProviderAppConfigCreateInput,
  WorkspaceProviderAppConfigUpdateInput,
} from '../../../generated/prisma';

@Injectable()
export class ProviderAppConfigRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(provider?: WorkspaceProvider): Promise<WorkspaceProviderAppConfig[]> {
    return this.prisma.orm.public.WorkspaceProviderAppConfig.with(optionalFilters({ provider }))
      .orderBy([(config) => config.provider.asc(), (config) => config.name.asc()])
      .all();
  }

  async findById(id: string): Promise<WorkspaceProviderAppConfig | null> {
    return this.prisma.orm.public.WorkspaceProviderAppConfig.where({ id }).first();
  }

  async findByProviderAndName(
    provider: WorkspaceProvider,
    name: string,
  ): Promise<WorkspaceProviderAppConfig | null> {
    return this.prisma.orm.public.WorkspaceProviderAppConfig.where({ provider, name }).first();
  }

  async create(data: WorkspaceProviderAppConfigCreateInput): Promise<WorkspaceProviderAppConfig> {
    return this.prisma.orm.public.WorkspaceProviderAppConfig.create(data);
  }

  async update(
    id: string,
    data: WorkspaceProviderAppConfigUpdateInput,
  ): Promise<WorkspaceProviderAppConfig> {
    return this.prisma.orm.public.WorkspaceProviderAppConfig.where({ id })
      .updateFirst(data)
      .then((row) => requireRow(row, 'WorkspaceProviderAppConfig'));
  }

  async delete(id: string): Promise<void> {
    requireRow(
      await this.prisma.orm.public.WorkspaceProviderAppConfig.where({ id }).deleteFirst(),
      'WorkspaceProviderAppConfig',
    );
  }
}
