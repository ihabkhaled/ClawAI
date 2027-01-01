import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  WorkspaceProvider,
  WorkspaceProviderDefinition,
  WorkspaceProviderDefinitionCreateInput,
} from '../../../generated/prisma';

@Injectable()
export class ProviderDefinitionRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(): Promise<WorkspaceProviderDefinition[]> {
    return this.prisma.orm.public.WorkspaceProviderDefinition.orderBy((definition) =>
      definition.displayName.asc(),
    ).all();
  }

  async findByProvider(provider: WorkspaceProvider): Promise<WorkspaceProviderDefinition | null> {
    return this.prisma.orm.public.WorkspaceProviderDefinition.where({ provider }).first();
  }

  async findById(id: string): Promise<WorkspaceProviderDefinition | null> {
    return this.prisma.orm.public.WorkspaceProviderDefinition.where({ id }).first();
  }

  async upsert(
    provider: WorkspaceProvider,
    data: WorkspaceProviderDefinitionCreateInput,
  ): Promise<WorkspaceProviderDefinition> {
    const update: Partial<WorkspaceProviderDefinitionCreateInput> = {
      displayName: data.displayName,
      description: data.description,
      authModes: data.authModes,
      defaultAuthMode: data.defaultAuthMode,
      configSchema: data.configSchema,
      capabilities: data.capabilities,
      supportedObjects: data.supportedObjects,
      supportedActions: data.supportedActions,
      iconUrl: data.iconUrl,
      docsUrl: data.docsUrl,
      adapterKey: data.adapterKey,
      status: data.status,
      version: data.version,
    };
    return this.prisma.orm.public.WorkspaceProviderDefinition.upsert({
      create: { ...data, provider },
      update,
      conflictOn: ['provider'],
    });
  }
}
