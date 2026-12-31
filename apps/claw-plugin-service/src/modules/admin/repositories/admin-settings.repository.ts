import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { toJsonValue } from '../../../common/utilities/to-json-value.utility';
import { type PluginSettingRow } from '../types/admin.types';

@Injectable()
export class AdminSettingsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(): Promise<PluginSettingRow[]> {
    return this.prisma.orm.public.PluginSetting.select('key', 'value', 'updatedAt').all();
  }

  /** Writes every value or none: the admin sees one consistent change. */
  async upsertMany(values: Record<string, boolean | number>, updatedBy: string): Promise<void> {
    await this.prisma.transaction(async (tx) => {
      for (const [key, value] of Object.entries(values)) {
        await tx.orm.public.PluginSetting.upsert({
          create: { key, value: toJsonValue(value), updatedBy },
          update: { value: toJsonValue(value), updatedBy },
          conflictOn: ['key'],
        });
      }
    });
  }
}
