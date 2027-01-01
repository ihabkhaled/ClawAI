import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  WorkspaceChainTemplate,
  WorkspaceChainTemplateCreateInput,
} from '../../../generated/prisma';

@Injectable()
export class ChainTemplateRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(): Promise<WorkspaceChainTemplate[]> {
    return this.prisma.orm.public.WorkspaceChainTemplate.orderBy((template) =>
      template.name.asc(),
    ).all();
  }

  async findByKey(key: string): Promise<WorkspaceChainTemplate | null> {
    return this.prisma.orm.public.WorkspaceChainTemplate.where({ key }).first();
  }

  async upsert(
    key: string,
    data: WorkspaceChainTemplateCreateInput,
  ): Promise<WorkspaceChainTemplate> {
    const update: Partial<WorkspaceChainTemplateCreateInput> = {
      name: data.name,
      description: data.description,
      category: data.category,
      requiredProviders: data.requiredProviders,
      dslTemplate: data.dslTemplate,
      version: data.version,
    };
    return this.prisma.orm.public.WorkspaceChainTemplate.upsert({
      create: { ...data, key },
      update,
      conflictOn: ['key'],
    });
  }
}
