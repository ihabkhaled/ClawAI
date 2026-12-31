import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';

import { AppConfig } from '../../../app/config/app.config';
import { createPrismaDatabase, type PrismaDatabase } from '../../../generated/prisma/client';
import type { VisibleSession } from './visible-columns.types';
import { visibleModels, visibleTransaction } from './visible-columns.utility';

/**
 * The service's database: the query members of the Prisma 8 client. A transaction callback gets the same
 * members, so a method that takes a `VisibleSession` runs on either. `paygReservationId` is left out of
 * image-generation reads and writes unless a query selects it.
 */
@Injectable()
export class PrismaService implements VisibleSession, OnModuleInit, OnModuleDestroy {
  private readonly database: PrismaDatabase = createPrismaDatabase(
    AppConfig.get().IMAGE_DATABASE_URL,
  );

  readonly orm = { public: visibleModels(this.database.orm.public) };
  readonly sql = this.database.sql;
  readonly raw = this.database.raw;
  readonly query: PrismaDatabase['query'] = this.database.query.bind(this.database);
  readonly execute: PrismaDatabase['execute'] = this.database.execute.bind(this.database);
  readonly transaction = visibleTransaction(this.database.transaction.bind(this.database));

  async onModuleInit(): Promise<void> {
    await this.database.connect();
  }

  async onModuleDestroy(): Promise<void> {
    await this.database.close();
  }
}
