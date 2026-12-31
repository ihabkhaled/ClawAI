import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { type RuntimeSettingRow } from '../types/runtime-settings.types';

@Injectable()
export class RuntimeSettingsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findByKeys(keys: readonly string[]): Promise<RuntimeSettingRow[]> {
    return this.prisma.orm.public.PluginSetting.where((setting) => setting.key.in([...keys]))
      .select('key', 'value')
      .all();
  }
}
