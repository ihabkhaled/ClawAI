import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type RuntimeConfig, type RuntimeType } from '../../../generated/prisma';
import { type CreateRuntimeConfigData, type UpdateRuntimeConfigData } from '../types/ollama.types';

@Injectable()
export class RuntimeConfigsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: CreateRuntimeConfigData): Promise<RuntimeConfig> {
    return this.prisma.orm.public.RuntimeConfig.create(data);
  }

  async findByRuntime(runtime: RuntimeType): Promise<RuntimeConfig | null> {
    return this.prisma.orm.public.RuntimeConfig.where({ runtime }).first();
  }

  async findAll(): Promise<RuntimeConfig[]> {
    return this.prisma.orm.public.RuntimeConfig.orderBy((config) => config.createdAt.desc()).all();
  }

  async update(id: string, data: UpdateRuntimeConfigData): Promise<RuntimeConfig> {
    return this.prisma.orm.public.RuntimeConfig.where({ id })
      .updateFirst(data)
      .then((row) => requireRow(row, 'RuntimeConfig'));
  }

  async upsertByRuntime(data: CreateRuntimeConfigData): Promise<RuntimeConfig> {
    return this.prisma.orm.public.RuntimeConfig.upsert({
      create: data,
      update: { baseUrl: data.baseUrl, isEnabled: data.isEnabled },
      conflictOn: ['runtime'],
    });
  }

  async delete(id: string): Promise<RuntimeConfig> {
    return this.prisma.orm.public.RuntimeConfig.where({ id })
      .deleteFirst()
      .then((row) => requireRow(row, 'RuntimeConfig'));
  }
}
