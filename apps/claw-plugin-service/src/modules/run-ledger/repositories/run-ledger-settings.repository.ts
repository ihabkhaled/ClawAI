import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';

@Injectable()
export class RunLedgerSettingsRepository {
  constructor(private readonly prisma: PrismaService) {}

  findByKeys(keys: readonly string[]): Promise<Array<{ key: string; value: unknown }>> {
    return this.prisma.pluginSetting.findMany({
      where: { key: { in: [...keys] } },
      select: { key: true, value: true },
    });
  }
}
