import type { PostgresTransactionContext } from '@prisma/orm-postgres/runtime';

import type {
  ContextPackItem as ContextPackItemRow,
  Contract,
  MemoryRecord as MemoryRecordRow,
  WorkspaceObjectEmbedding as WorkspaceObjectEmbeddingRow,
} from '../../../generated/prisma';
import type { PrismaModels, PrismaSession } from '../../../generated/prisma/client';
import type { VisibleCollections } from './visible-columns.utility';

/** The rows the application sees: the `embedding` vector stays in the database. */
export type MemoryRecord = Omit<MemoryRecordRow, 'embedding'>;
export type ContextPackItem = Omit<ContextPackItemRow, 'embedding'>;
export type WorkspaceObjectEmbedding = Omit<WorkspaceObjectEmbeddingRow, 'embedding'>;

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
