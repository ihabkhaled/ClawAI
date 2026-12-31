import type { PostgresTransactionContext } from '@prisma/orm-postgres/runtime';

import type { Contract } from '../../../generated/prisma';
import type { PrismaModels, PrismaSession } from '../../../generated/prisma/client';
import type { VisibleCollections } from './visible-columns.utility';

export type VisibleModels = Omit<PrismaModels, keyof VisibleCollections> & VisibleCollections;

/** `PrismaSession` with those models already narrowed, on the client and inside a transaction. */
export type VisibleSession = Pick<PrismaSession, 'sql' | 'raw' | 'query' | 'execute'> & {
  readonly orm: { readonly public: VisibleModels };
  readonly transaction: <Result>(
    work: (tx: VisibleSession) => PromiseLike<Result>,
    options?: { readonly timeout?: number },
  ) => Promise<Result>;
};

export type RunTransaction = <Result>(
  work: (tx: PostgresTransactionContext<Contract>) => PromiseLike<Result>,
  options?: { readonly timeout?: number },
) => Promise<Result>;
