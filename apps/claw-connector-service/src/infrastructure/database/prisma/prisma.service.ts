import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';

import { AppConfig } from '../../../app/config/app.config';
import {
  createPrismaDatabase,
  type PrismaDatabase,
  type PrismaSession,
} from '../../../generated/prisma/client';
import { CONNECTOR_TRANSACTION_TIMEOUT_MS } from './prisma.constants';

/**
 * The service's database: the query members of the Prisma 8 client. A transaction callback gets the same
 * members, so a method that takes a `PrismaSession` runs on either.
 */
@Injectable()
export class PrismaService implements PrismaSession, OnModuleInit, OnModuleDestroy {
  private readonly database: PrismaDatabase = createPrismaDatabase(
    AppConfig.get().CONNECTOR_DATABASE_URL,
    { transactionOptions: { timeout: CONNECTOR_TRANSACTION_TIMEOUT_MS } },
  );

  readonly orm = this.database.orm;
  readonly sql = this.database.sql;
  readonly raw = this.database.raw;
  readonly query: PrismaDatabase['query'] = this.database.query.bind(this.database);
  readonly execute: PrismaDatabase['execute'] = this.database.execute.bind(this.database);
  readonly transaction: PrismaDatabase['transaction'] = this.database.transaction.bind(
    this.database,
  );

  async onModuleInit(): Promise<void> {
    await this.database.connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.database.close();
  }
}
