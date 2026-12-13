import { Injectable } from '@nestjs/common';

import { Prisma } from '../../../../generated/prisma';
import { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import type { HighlightSourceFetchCallKind } from '../types/highlight-source-fetch.types';

/** Paid calls per UTC day. The cap is checked and the count taken in one statement, so replicas cannot overshoot it. */
@Injectable()
export class HighlightSourceFetchDayRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Takes one call of this kind when the day's facts and link calls together are still below `maxPerDay`.
   * One INSERT .. ON CONFLICT DO UPDATE .. WHERE: Postgres locks the row, so two concurrent admits
   * re-check the cap against the winner's count. A cap of 0 admits nothing, not even the first call.
   */
  async admit(
    day: string,
    kind: HighlightSourceFetchCallKind,
    maxPerDay: number,
  ): Promise<boolean> {
    const column = Prisma.raw(kind === 'facts' ? 'facts_calls' : 'link_calls');
    const first = kind === 'facts' ? Prisma.sql`1, 0` : Prisma.sql`0, 1`;
    const rows = await this.prisma.$queryRaw<Array<{ day: string }>>(Prisma.sql`
      INSERT INTO highlight_source_fetch_days (day, facts_calls, link_calls, updated_at)
      SELECT ${day}::text, ${first}, now() WHERE ${maxPerDay}::int > 0
      ON CONFLICT (day) DO UPDATE
        SET ${column} = highlight_source_fetch_days.${column} + 1, updated_at = now()
        WHERE highlight_source_fetch_days.facts_calls + highlight_source_fetch_days.link_calls < ${maxPerDay}::int
      RETURNING day`);
    return rows.length === 1;
  }

  /** Facts and link calls made on this day. */
  async count(day: string): Promise<number> {
    const row = await this.prisma.highlightSourceFetchDay.findUnique({ where: { day } });
    return row === null ? 0 : row.factsCalls + row.linkCalls;
  }
}
