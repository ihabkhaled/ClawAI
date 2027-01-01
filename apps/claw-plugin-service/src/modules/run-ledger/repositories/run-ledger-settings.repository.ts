import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';

@Injectable()
export class RunLedgerSettingsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async findByKeys(keys: readonly string[]): Promise<Array<{ key: string; value: unknown }>> {
    return this.prisma.orm.public.PluginSetting.where((setting) => setting.key.in([...keys]))
      .select('key', 'value')
      .all();
  }
}
