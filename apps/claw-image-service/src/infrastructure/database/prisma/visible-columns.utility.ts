import type { ImageGeneration } from '../../../generated/prisma';
import type { PrismaModels, PrismaTransaction } from '../../../generated/prisma/client';
import { columnsWithout } from './columns-without.utility';
import type { RunTransaction, VisibleModels, VisibleSession } from './visible-columns.types';

/**
 * The models with a column no ordinary read returns, each already selecting everything else. Rows go to
 * the browser as they are, and `paygReservationId` is an internal auth-service id: only a query that
 * names it in its own `select` (the stale-job recovery) gets it.
 */
export class VisibleCollections {
  readonly ImageGeneration;

  constructor(models: PrismaModels) {
    this.ImageGeneration = models.ImageGeneration.select(
      ...columnsWithout<ImageGeneration, 'paygReservationId'>('ImageGeneration', [
        'paygReservationId',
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
