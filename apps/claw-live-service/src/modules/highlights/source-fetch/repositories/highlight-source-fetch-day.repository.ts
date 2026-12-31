import { Injectable } from '@nestjs/common';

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
    const facts = kind === 'facts' ? 1 : 0;
    const link = 1 - facts;
    const rows = await this.prisma.query(
      this.prisma.raw.sql`
      INSERT INTO highlight_source_fetch_days (day, facts_calls, link_calls, updated_at)
      SELECT ${day}::text, ${facts}::int, ${link}::int, now() WHERE ${maxPerDay}::int > 0
      ON CONFLICT (day) DO UPDATE
        SET facts_calls = highlight_source_fetch_days.facts_calls + ${facts}::int,
            link_calls = highlight_source_fetch_days.link_calls + ${link}::int,
            updated_at = now()
        WHERE highlight_source_fetch_days.facts_calls + highlight_source_fetch_days.link_calls < ${maxPerDay}::int
      RETURNING day`
        .returnsRow({ day: 'pg/text@1' })
        .build(),
    );
    return rows.length === 1;
  }

  /** Facts and link calls made on this day. */
  async count(day: string): Promise<number> {
    const row = await this.prisma.orm.public.HighlightSourceFetchDay.where({ day }).first();
    return row === null ? 0 : row.factsCalls + row.linkCalls;
  }
}
