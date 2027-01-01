import { and, or } from '@prisma/orm-postgres/orm-client';
import { withRelation } from '@claw/shared-utilities';
import { Injectable } from '@nestjs/common';

import { LiveTranslationTarget } from '../../../generated/prisma';
import { PrismaService } from '../../../infrastructure/database/prisma/prisma.service';
import { MIN_POSITION_AT } from '../constants/history.constants';
import type {
  CaptionRow,
  CoverageInterval,
  HistoryCursor,
  SessionRowWithStream,
  StoredEventRow,
  StoredTranslation,
} from '../types/history.types';

@Injectable()
export class HistoryRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The user's sessions, newest first; `take` is limit + 1 so the caller can tell if more remain. */
  async listSessions(
    userId: string,
    cursorAt: Date | null,
    cursor: HistoryCursor | null,
    take: number,
  ): Promise<SessionRowWithStream[]> {
    const rows = await this.prisma.orm.public.LiveViewerSession.where({ userId })
      .include('stream', (stream) =>
        stream.select('title', 'sourceKind', 'sourceUrl', 'accessScope'),
      )
      .include('run', (run) => run.select('startedAt'))
      .with(
        (query) =>
          cursorAt !== null &&
          cursor !== null &&
          query.where((session) =>
            or(
              session.createdAt.lt(cursorAt),
              and(session.createdAt.eq(cursorAt), session.id.lt(cursor.id)),
            ),
          ),
      )
      .orderBy([(session) => session.createdAt.desc(), (session) => session.id.desc()])
      .limit(take)
      .all();
    return rows.map((row) => withRelation(row, 'stream'));
  }

  async findOwnedSession(userId: string, sessionId: string): Promise<SessionRowWithStream | null> {
    const row = await this.prisma.orm.public.LiveViewerSession.where({ id: sessionId, userId })
      .include('stream', (stream) =>
        stream.select('title', 'sourceKind', 'sourceUrl', 'accessScope'),
      )
      .include('run', (run) => run.select('startedAt'))
      .first();
    return row === null ? null : withRelation(row, 'stream');
  }

  async listCoverage(sessionId: string): Promise<CoverageInterval[]> {
    return this.prisma.orm.public.LiveSessionCoverage.where({ sessionId })
      .select('id', 'fromAt', 'toAt', 'endsInGap')
      .orderBy((coverage) => coverage.fromAt.asc())
      .all();
  }

  /**
   * Ids of the run's cards whose [startAt, endAt ?? startAt] intersects any coverage interval of the
   * session, in (startAt, id) order, after the cursor.
   */
  async eventIdsInCoverage(
    runId: string,
    sessionId: string,
    cursor: HistoryCursor | null,
    take: number,
  ): Promise<string[]> {
    // Without a cursor the position is before every card: the lowest int8 and an empty id.
    const at = cursor === null ? MIN_POSITION_AT : BigInt(cursor.at);
    const afterId = cursor === null ? '' : cursor.id;
    const plan = this.prisma.raw.sql`
      SELECT e.id
      FROM live_feed_events e
      WHERE e.run_id = ${runId}
        AND EXISTS (
          SELECT 1 FROM live_session_coverage c
          WHERE c.session_id = ${sessionId}
            AND c.from_at <= COALESCE(e.end_at, e.start_at)
            AND c.to_at >= e.start_at
        )
        AND (e.start_at, e.id) > (${at}, ${afterId})
      ORDER BY e.start_at ASC, e.id ASC
      LIMIT ${take}
    `
      .returnsRow({ id: 'pg/text@1' })
      .build();
    const rows = await this.prisma.query(plan);
    return rows.map((row) => row.id);
  }

  /** The run's spoken lines inside the session's coverage, oldest first; `take` bounds the export. */
  async captionsInCoverage(runId: string, sessionId: string, take: number): Promise<CaptionRow[]> {
    const plan = this.prisma.raw.sql`
      SELECT s.id, s.start_at AS "startAt", s.text, s.language
      FROM live_transcript_segments s
      WHERE s.run_id = ${runId}
        AND EXISTS (
          SELECT 1 FROM live_session_coverage c
          WHERE c.session_id = ${sessionId}
            AND c.from_at <= s.end_at
            AND c.to_at >= s.start_at
        )
      ORDER BY s.start_at ASC, s.seq ASC
      LIMIT ${take}
    `
      .returnsRow({
        id: 'pg/text@1',
        startAt: 'pg/int8@1',
        text: 'pg/text@1',
        language: { codecId: 'pg/text@1', nullable: true },
      })
      .build();
    return this.prisma.query(plan);
  }

  async captionTranslations(
    ids: string[],
    language: string,
  ): Promise<{ targetId: string; text: string }[]> {
    return this.prisma.orm.public.LiveTranslation.where({
      targetKind: LiveTranslationTarget.SEGMENT,
      language,
      sourceVersion: 1,
    })
      .where((translation) => translation.targetId.in(ids))
      .select('targetId', 'text')
      .all();
  }

  async eventsByIds(ids: string[]): Promise<StoredEventRow[]> {
    const rows = await this.prisma.orm.public.LiveFeedEvent.where((event) =>
      event.id.in(ids),
    ).all();
    const byId = new Map(rows.map((row) => [row.id, row]));
    return ids.flatMap((id) => {
      const row = byId.get(id);
      return row === undefined ? [] : [row];
    });
  }

  async translationsFor(ids: string[], language: string): Promise<StoredTranslation[]> {
    return this.prisma.orm.public.LiveTranslation.where({
      targetKind: LiveTranslationTarget.EVENT,
      language,
    })
      .where((translation) => translation.targetId.in(ids))
      .select('targetId', 'sourceVersion', 'title', 'text')
      .all();
  }

  findEvent(eventId: string): Promise<{
    id: string;
    runId: string;
    startAt: bigint;
    endAt: bigint | null;
    version: number;
  } | null> {
    return this.prisma.orm.public.LiveFeedEvent.where({ id: eventId })
      .select('id', 'runId', 'startAt', 'endAt', 'version')
      .first();
  }

  /** The user's newest session on the event's run whose coverage includes the event, or null. */
  findSessionCoveringEvent(
    userId: string,
    event: { runId: string; startAt: bigint; endAt: bigint | null },
  ): Promise<{ id: string } | null> {
    return this.prisma.orm.public.LiveViewerSession.where({ userId, runId: event.runId })
      .where((session) =>
        session.coverage.some((coverage) =>
          and(coverage.fromAt.lte(event.endAt ?? event.startAt), coverage.toAt.gte(event.startAt)),
        ),
      )
      .select('id')
      .orderBy((session) => session.createdAt.desc())
      .first();
  }

  async listVersions(
    eventId: string,
    take: number,
  ): Promise<{ version: number; title: string; body: string; createdAt: Date }[]> {
    return this.prisma.orm.public.LiveFeedEventVersion.where({ eventId })
      .select('version', 'title', 'body', 'createdAt')
      .orderBy((version) => version.version.asc())
      .limit(take)
      .all();
  }
}
