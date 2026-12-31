import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  seedEvent,
  seedRun,
  seedSession,
  seedStream,
} from '../../../../infrastructure/database/prisma/__tests__/support/live-rows';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import type { PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { HistoryRepository } from '../history.repository';

describe.skipIf(!specDatabaseUrl)('HistoryRepository on PostgreSQL', () => {
  let prisma: PrismaService;
  let repository: HistoryRepository;
  let close: () => Promise<void>;

  const userId = `user-${randomUUID()}`;
  let streamId: string;
  let runId: string;
  let older: string;
  let newer: string;
  let events: string[];

  beforeAll(async () => {
    ({ prisma, close } = connectSpecDatabase());
    repository = new HistoryRepository(prisma);
    streamId = await seedStream(prisma, { title: 'Keynote' });
    runId = await seedRun(prisma, streamId, { startedAt: new Date('2026-01-01T10:00:00Z') });
    const session = (createdAt: string): Promise<string> =>
      seedSession(prisma, streamId, { userId, runId, createdAt: new Date(createdAt) });
    older = await session('2026-01-01T11:00:00Z');
    newer = await session('2026-01-02T11:00:00Z');
    // Covered: [100, 200] then [500, 600].
    await prisma.orm.public.LiveSessionCoverage.createAndCount([
      { sessionId: newer, runId, fromAt: 500n, toAt: 600n, endsInGap: true },
      { sessionId: newer, runId, fromAt: 100n, toAt: 200n },
    ]);
    events = [
      await seedEvent(prisma, runId, 50n, { endAt: 100n }),
      await seedEvent(prisma, runId, 150n),
      await seedEvent(prisma, runId, 300n),
      await seedEvent(prisma, runId, 600n, { endAt: 900n }),
    ];
  });

  afterAll(async () => close());

  it('lists only this user’s sessions, newest first, and pages after a cursor', async () => {
    const all = await repository.listSessions(userId, null, null, 10);
    expect(all.map((row) => row.id)).toEqual([newer, older]);
    expect(all[0]).toMatchObject({
      stream: { title: 'Keynote', sourceKind: 'YOUTUBE', accessScope: 'public' },
      run: { startedAt: new Date('2026-01-01T10:00:00Z') },
    });
    const after = await repository.listSessions(
      userId,
      all[0]!.createdAt,
      { at: all[0]!.createdAt.toISOString(), id: newer },
      10,
    );
    expect(after.map((row) => row.id)).toEqual([older]);
    expect(await repository.listSessions(userId, null, null, 1)).toHaveLength(1);
  });

  it('finds a session for its owner only', async () => {
    expect((await repository.findOwnedSession(userId, older))?.stream.title).toBe('Keynote');
    expect(await repository.findOwnedSession('someone-else', older)).toBeNull();
  });

  it('keeps cards and captions to the covered intervals', async () => {
    expect(
      (await repository.listCoverage(newer)).map((row) => [row.fromAt, row.endsInGap]),
    ).toEqual([
      [100n, false],
      [500n, true],
    ]);
    const [first, second, , fourth] = events as [string, string, string, string];
    expect(await repository.eventIdsInCoverage(runId, newer, null, 10)).toEqual([
      first,
      second,
      fourth,
    ]);
    expect(await repository.eventIdsInCoverage(runId, newer, { at: '50', id: first }, 1)).toEqual([
      second,
    ]);

    const segment = (seq: number, startAt: bigint, language: string | null): Promise<unknown> =>
      prisma.orm.public.LiveTranscriptSegment.create({
        runId,
        seq,
        startAt,
        endAt: startAt + 10n,
        text: `line ${String(seq)}`,
        language,
      });
    await segment(2, 550n, null);
    await segment(1, 120n, 'en');
    await segment(3, 300n, 'en');
    const captions = await repository.captionsInCoverage(runId, newer, 10);
    expect(captions.map((row) => [row.startAt, row.text, row.language])).toEqual([
      [120n, 'line 1', 'en'],
      [550n, 'line 2', null],
    ]);
  });

  it('returns stored cards in the asked order with their translations', async () => {
    const [first, second] = events as [string, string];
    const translate = (targetKind: string, targetId: string, language: string): Promise<unknown> =>
      prisma.orm.public.LiveTranslation.create({
        runId,
        targetKind: targetKind as 'EVENT',
        targetId,
        language,
        sourceVersion: 1,
        text: `${language}:${targetKind}`,
      });
    await translate('EVENT', first, 'ar');
    await translate('SEGMENT', first, 'ar');
    await translate('EVENT', second, 'fr');

    expect((await repository.eventsByIds([second, 'missing', first])).map((row) => row.id)).toEqual(
      [second, first],
    );
    expect(
      (await repository.translationsFor([first, second], 'ar')).map((row) => row.text),
    ).toEqual(['ar:EVENT']);
    expect(await repository.captionTranslations([first], 'ar')).toEqual([
      { targetId: first, text: 'ar:SEGMENT' },
    ]);
  });

  it('finds a card, the session that covered it and its versions', async () => {
    const [, second, third] = events as [string, string, string];
    expect(await repository.findEvent(second)).toEqual({
      id: second,
      runId,
      startAt: 150n,
      endAt: null,
      version: 1,
    });
    expect(await repository.findEvent('missing')).toBeNull();
    const covered = await repository.findSessionCoveringEvent(userId, {
      runId,
      startAt: 150n,
      endAt: null,
    });
    expect(covered).toEqual({ id: newer });
    expect(
      await repository.findSessionCoveringEvent(userId, { runId, startAt: 300n, endAt: 310n }),
    ).toBeNull();
    for (const version of [2, 1]) {
      await prisma.orm.public.LiveFeedEventVersion.create({
        eventId: third,
        version,
        title: `v${String(version)}`,
        body: 'b',
      });
    }
    expect((await repository.listVersions(third, 5)).map((row) => row.title)).toEqual(['v1', 'v2']);
  });
});
