import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';

import { AppConfig } from '../../../app/config/app.config';
import { PrismaClient } from '../../../generated/prisma';
import { CONNECTOR_TRANSACTION_TIMEOUT_MS } from './prisma.constants';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    super({
      adapter: new PrismaPg({ connectionString: AppConfig.get().CONNECTOR_DATABASE_URL }),
      transactionOptions: { timeout: CONNECTOR_TRANSACTION_TIMEOUT_MS },
    });
  }

  async onModuleInit(): Promise<void> {
    await this.$connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
