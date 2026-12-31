import { requireRow } from '@claw/shared-utilities';
import { and, optionalFilters, or } from '@prisma/orm-postgres/orm-client';
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type LocalModel, type RuntimeType } from '../../../generated/prisma';
import type { PrismaModels } from '../../../generated/prisma/client';
import {
  type CreateLocalModelData,
  type InstalledModelDedupRef,
  type LocalModelFilters,
} from '../types/ollama.types';
import { DEPRECATED_DEFAULT_LOCAL_MODEL_KEYS } from '../constants/default-models.constants';

@Injectable()
export class LocalModelsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: CreateLocalModelData): Promise<LocalModel> {
    return this.prisma.orm.public.LocalModel.create(data);
  }

  async findById(id: string): Promise<LocalModel | null> {
    return this.prisma.orm.public.LocalModel.where({ id }).first();
  }

  async findAll(filters: LocalModelFilters, page: number, limit: number): Promise<LocalModel[]> {
    const skip = (page - 1) * limit;

    return this.matching(filters)
      .include('roles')
      .orderBy((model) => model.createdAt.desc())
      .offset(skip)
      .limit(limit)
      .all();
  }

  async countAll(filters: LocalModelFilters): Promise<number> {
    const { total } = await this.matching(filters).aggregate((agg) => ({ total: agg.count() }));
    return total;
  }

  async upsertByNameTagRuntime(data: CreateLocalModelData): Promise<LocalModel> {
    return this.prisma.orm.public.LocalModel.upsert({
      create: data,
      update: {
        sizeBytes: data.sizeBytes,
        family: data.family,
        parameters: data.parameters,
        quantization: data.quantization,
        category: data.category,
        isInstalled: data.isInstalled ?? true,
      },
      conflictOn: ['name', 'tag', 'runtime'],
    });
  }

  async findByRuntime(runtime: RuntimeType): Promise<LocalModel[]> {
    return this.prisma.orm.public.LocalModel.where({ runtime, isInstalled: true })
      .include('roles')
      .all();
  }

  async findAllInstalled(): Promise<LocalModel[]> {
    return this.prisma.orm.public.LocalModel.where({ isInstalled: true })
      .orderBy((model) => model.name.asc())
      .all();
  }

  async findInstalledForDedup(): Promise<InstalledModelDedupRef[]> {
    return this.prisma.orm.public.LocalModel.where({ isInstalled: true })
      .select('name', 'tag')
      .all();
  }

  async findAllInstalledWithRoles(): Promise<LocalModel[]> {
    return this.prisma.orm.public.LocalModel.where({ isInstalled: true })
      .include('roles')
      .orderBy((model) => model.name.asc())
      .all();
  }

  async markMissingAsUninstalled(presentKeys: string[], runtime: RuntimeType): Promise<number> {
    const allInstalled = await this.prisma.orm.public.LocalModel.where({
      runtime,
      isInstalled: true,
    }).all();

    let count = 0;
    for (const model of allInstalled) {
      const key = `${model.name}:${model.tag}`;
      if (!presentKeys.includes(key)) {
        requireRow(
          await this.prisma.orm.public.LocalModel.where({ id: model.id }).updateFirst({
            isInstalled: false,
          }),
          'LocalModel',
        );
        count++;
      }
    }
    return count;
  }

  async delete(id: string): Promise<LocalModel> {
    return this.prisma.orm.public.LocalModel.where({ id })
      .deleteFirst()
      .then((row) => requireRow(row, 'LocalModel'));
  }

  async deleteDeprecatedDefaults(runtime: RuntimeType): Promise<number> {
    const keys = [...DEPRECATED_DEFAULT_LOCAL_MODEL_KEYS];
    if (keys.length === 0) {
      return 0;
    }

    return this.prisma.orm.public.LocalModel.where({ runtime })
      .where((model) =>
        or(
          ...keys.map((key) => {
            const [name, tag] = key.split(':');
            return name && tag ? and(model.name.eq(name), model.tag.eq(tag)) : model.name.eq(key);
          }),
        ),
      )
      .deleteAndCount();
  }

  private matching(filters: LocalModelFilters): PrismaModels['LocalModel'] {
    return this.prisma.orm.public.LocalModel.with(
      optionalFilters({ runtime: filters.runtime, isInstalled: filters.isInstalled }),
    );
  }
}
