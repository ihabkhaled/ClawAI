import type {
  MemoryRecord as MemoryRecordRow,
  WorkspaceObjectEmbedding as WorkspaceObjectEmbeddingRow,
} from '../../../generated/prisma';
import type { PrismaModels, PrismaTransaction } from '../../../generated/prisma/client';
import { columnsWithout } from './columns-without.utility';
import { CONTEXT_PACK_ITEM_COLUMNS } from './constants/visible-columns.constants';
import type { RunTransaction, VisibleModels, VisibleSession } from './visible-columns.types';

/**
 * The models with a vector column, each already selecting everything else. Prisma 8 would return the
 * vector on every read and write, and those rows go to the browser as they are.
 */
export class VisibleCollections {
  readonly ContextPackItem;
  readonly MemoryRecord;
  readonly WorkspaceObjectEmbedding;

  constructor(models: PrismaModels) {
    this.ContextPackItem = models.ContextPackItem.select(...CONTEXT_PACK_ITEM_COLUMNS);
    this.MemoryRecord = models.MemoryRecord.select(
      ...columnsWithout<MemoryRecordRow, 'embedding'>('MemoryRecord', ['embedding']),
    );
    this.WorkspaceObjectEmbedding = models.WorkspaceObjectEmbedding.select(
      ...columnsWithout<WorkspaceObjectEmbeddingRow, 'embedding'>('WorkspaceObjectEmbedding', [
        'embedding',
      ]),
    );
  }
}

export function visibleModels(models: PrismaModels): VisibleModels {
  let narrowed: VisibleCollections | undefined;
  return new Proxy(models, {
    get(target, name) {
      narrowed ??= new VisibleCollections(target);
      return Reflect.get(Object.hasOwn(narrowed, name) ? narrowed : target, name) as unknown;
    },
  }) as VisibleModels;
}

export function visibleTransaction(run: RunTransaction): VisibleSession['transaction'] {
  return (work, options) => run((tx) => work(visibleSession(tx)), options);
}

function visibleSession(tx: PrismaTransaction): VisibleSession {
  return {
    orm: { public: visibleModels(tx.orm.public) },
    sql: tx.sql,
    raw: tx.raw,
    query: tx.query.bind(tx),
    execute: tx.execute.bind(tx),
    transaction: visibleTransaction(tx.transaction.bind(tx)),
  };
}
