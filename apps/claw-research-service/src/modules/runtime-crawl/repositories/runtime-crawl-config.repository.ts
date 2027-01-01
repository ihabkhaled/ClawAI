import { requireRow } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { RUNTIME_CRAWL_CONFIG_ID } from '../constants/runtime-crawl.constants';
import type {
  RuntimeCrawlConfig,
  RuntimeCrawlConfigCreateInput,
  RuntimeCrawlConfigUpdateInput,
} from '../../../generated/prisma';

@Injectable()
export class RuntimeCrawlConfigRepository {
  constructor(private readonly prisma: PrismaService) {}

  async find(): Promise<RuntimeCrawlConfig | null> {
    return this.prisma.orm.public.RuntimeCrawlConfig.where({ id: RUNTIME_CRAWL_CONFIG_ID }).first();
  }

  async create(data: Omit<RuntimeCrawlConfigCreateInput, 'id'>): Promise<RuntimeCrawlConfig> {
    return this.prisma.orm.public.RuntimeCrawlConfig.create({
      id: RUNTIME_CRAWL_CONFIG_ID,
      ...data,
    });
  }

  async update(data: RuntimeCrawlConfigUpdateInput): Promise<RuntimeCrawlConfig> {
    return this.prisma.orm.public.RuntimeCrawlConfig.where({ id: RUNTIME_CRAWL_CONFIG_ID })
      .updateFirst(data)
      .then((row) => requireRow(row, 'RuntimeCrawlConfig'));
  }
}
