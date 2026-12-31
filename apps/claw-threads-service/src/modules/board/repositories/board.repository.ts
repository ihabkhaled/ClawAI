import { Injectable } from '@nestjs/common';

import type { PrismaSession } from '../../../generated/prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import type {
  BoardListParams,
  BoardRow,
  BoardSuggestRow,
  BoardTokenCorrection,
} from '../types/board.types';
import { firstTotal } from '../utilities/board-row.utility';
import {
  buildCountQuery,
  buildDidYouMeanQuery,
  buildListQuery,
  buildSuggestCountQuery,
  buildSuggestQuery,
  buildThresholdQuery,
} from '../utilities/board-sql.utility';

@Injectable()
export class BoardRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Runs a searching read in a short transaction that first sets the trigram thresholds locally.
   * The `%` and `<%` operators read those settings, and a pooled connection must never depend on a
   * value another request (or another service) left behind.
   */
  private searching<T>(run: (tx: PrismaSession) => Promise<T>): Promise<T> {
    return this.prisma.transaction(async (tx) => {
      await tx.query(buildThresholdQuery());
      return run(tx);
    });
  }

  list(params: BoardListParams): Promise<BoardRow[]> {
    const query = buildListQuery(params);
    const rows = params.q
      ? this.searching(async (tx) => tx.query(query))
      : Promise.resolve(this.prisma.query(query));
    // The reaction column is the database enum read as text, so its values are the enum's.
    return rows.then((found) => found as BoardRow[]);
  }

  async count(params: BoardListParams): Promise<number> {
    const query = buildCountQuery(params);
    const rows = params.q
      ? await this.searching(async (tx) => tx.query(query))
      : await this.prisma.query(query);
    return firstTotal(rows);
  }

  suggest(q: string, lang: string): Promise<BoardSuggestRow[]> {
    const query = buildSuggestQuery(q, lang);
    return this.searching(async (tx) => tx.query(query));
  }

  async suggestCount(q: string, lang: string): Promise<number> {
    const query = buildSuggestCountQuery(q, lang);
    return firstTotal(await this.searching(async (tx) => tx.query(query)));
  }

  closestWords(tokens: readonly string[], lang: string): Promise<BoardTokenCorrection[]> {
    const query = buildDidYouMeanQuery(tokens, lang);
    return this.searching(async (tx) => tx.query(query));
  }
}
