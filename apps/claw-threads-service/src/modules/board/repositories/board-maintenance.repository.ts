import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { sqlTag } from '../../../infrastructure/database/prisma/constants/sql.constants';
import {
  BOARD_DID_YOU_MEAN_MAX_WORD_LENGTH,
  BOARD_DID_YOU_MEAN_MIN_WORD_LENGTH,
  BOARD_MAINTENANCE_LOCK_KEY,
} from '../constants/board.constants';
import { VISIBLE_FROM } from '../constants/board-sql.constants';
import type { BoardMaintenanceCounts } from '../types/board.types';
import {
  buildDictionaryDeleteQuery,
  buildDictionaryUpsertQuery,
  buildTrendingRefreshQuery,
} from '../utilities/board-maintenance-sql.utility';

/** Rebuilds the two derived read structures of the Board: the word dictionary and the trending score. */
@Injectable()
export class BoardMaintenanceRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * One pass in one transaction. A transaction-level advisory lock makes replicas take turns: a replica
   * that does not get the lock skips the pass and returns null. Every statement is idempotent.
   */
  refresh(): Promise<BoardMaintenanceCounts | null> {
    return this.prisma.transaction(async (tx) => {
      const locked = await tx.query(
        sqlTag`SELECT pg_try_advisory_xact_lock(${BOARD_MAINTENANCE_LOCK_KEY}::bigint) AS ok`
          .returnsRow({ ok: 'pg/bool@1' })
          .build(),
      );
      if (locked[0]?.ok !== true) return null;
      const { affectedRows: wordsUpserted } = await tx.execute(
        buildDictionaryUpsertQuery(
          VISIBLE_FROM,
          BOARD_DID_YOU_MEAN_MIN_WORD_LENGTH,
          BOARD_DID_YOU_MEAN_MAX_WORD_LENGTH,
        ),
      );
      const { affectedRows: wordsRemoved } = await tx.execute(
        buildDictionaryDeleteQuery(
          VISIBLE_FROM,
          BOARD_DID_YOU_MEAN_MIN_WORD_LENGTH,
          BOARD_DID_YOU_MEAN_MAX_WORD_LENGTH,
        ),
      );
      const { affectedRows: trendingUpdated } = await tx.execute(buildTrendingRefreshQuery());
      return { wordsUpserted, wordsRemoved, trendingUpdated };
    });
  }
}
