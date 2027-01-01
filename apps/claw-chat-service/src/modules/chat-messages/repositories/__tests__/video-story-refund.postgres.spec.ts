// The refund intention and the hourly limit on a real PostgreSQL. Opt-in: VIDEO_PG_URL=<url of a migrated
// throwaway database> runs it, else the run's spec database; without both it is skipped.
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, type Mock, vi } from 'vitest';

import { createPrismaDatabase, type PrismaDatabase } from '../../../../generated/prisma/client';
import { VideoStoryRefundManager } from '../../managers/video-story-refund.manager';
import { VideoStoryRefundRepository } from '../video-story-refund.repository';

vi.mock('../../../../common/utilities', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  httpRequest: vi.fn().mockResolvedValue({ ok: true, status: 200, data: { pending: false } }),
  buildInterServiceAuthHeader: () => 'Service test-token',
}));
vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: () => ({ AUTH_SERVICE_URL: 'http://auth.test' }) },
}));

const URL = process.env['VIDEO_PG_URL'] ?? process.env['CLAW_SPEC_DATABASE_URL'];
/** Every registry default, except that an unsettled story counts as abandoned at once. */
const settings = {
  get: (definition: { key: string; default: number }) =>
    definition.key === 'chat.videoStoryRefundAbandonedAfterMs' ? -1_000 : definition.default,
};

describe.skipIf(URL === undefined)('video story refunds on PostgreSQL', () => {
  let clients: PrismaDatabase[] = [];
  // Made here, not in the body: the body runs even when the suite is skipped.
  beforeAll(() => {
    clients = [0, 1].map(() => createPrismaDatabase(URL ?? ''));
  });
  /** Two server copies over one database. */
  const copies = (): VideoStoryRefundManager[] =>
    clients.map(
      (client) =>
        new VideoStoryRefundManager(
          new VideoStoryRefundRepository(client as never),
          settings as never,
        ),
    );
  afterAll(async () => {
    await Promise.all(clients.map((client) => client.close()));
  });

  const rowsOf = async (userId: string) =>
    clients[0]!.orm.public.VideoStoryRefund.where({ userId }).all();
  const sent = async (): Promise<unknown[]> => {
    const { httpRequest } = (await vi.importMock('../../../../common/utilities')) as {
      httpRequest: Mock;
    };
    return httpRequest.mock.calls.map(
      (call) => (call[0] as { body: { requestIds: string[] } }).body.requestIds,
    );
  };

  // A copy may find the row another copy is just sending and send it too: auth-service books a hold once, by the
  // unique key of its ledger. What must hold here is one claim, one content and one settled row.
  it('claims an abandoned story once, however many copies sweep, and settles it', async () => {
    const userId = `u-${randomUUID()}`;
    const id = `video-director:${randomUUID()}:1`;
    const claim = vi.spyOn(VideoStoryRefundRepository.prototype, 'claim');
    const [first, second] = copies();
    await first!.open(userId, [id]); // then the process dies

    await Promise.all([first!.sweep(), second!.sweep()]);
    const sends = async (): Promise<number> =>
      (await sent()).filter((ids) => String(ids) === id).length;
    const before = await sends();
    await second!.sweep();

    const claims = await Promise.all(claim.mock.results.map((result) => result.value as unknown));
    claim.mockRestore();
    expect(claims.filter((answer) => answer === 'claimed')).toHaveLength(1);
    expect(before).toBeGreaterThanOrEqual(1);
    expect(before).toBeLessThanOrEqual(2);
    expect(await sends()).toBe(before); // a settled story is never sent again
    expect(await rowsOf(userId)).toMatchObject([{ id, state: 'DONE', attempts: 1 }]);
  });

  it('admits three of ten lost stories in an hour, from two copies at once', async () => {
    const userId = `u-${randomUUID()}`;
    const managers = copies();

    const given = await Promise.all(
      Array.from({ length: 10 }, async (_, i) => {
        const ids = [`video-director:${randomUUID()}:1`];
        await managers[i % 2]!.open(userId, ids);
        return managers[i % 2]!.refund(userId, ids);
      }),
    );

    expect(given.filter(Boolean)).toHaveLength(3);
    expect(await rowsOf(userId)).toHaveLength(3);
  });

  it('keeps nothing of a story that was delivered', async () => {
    const userId = `u-${randomUUID()}`;
    const ids = [`video-director:${randomUUID()}:1`];
    const [manager] = copies();
    await manager!.open(userId, ids);

    await manager!.keep(ids);

    expect(await rowsOf(userId)).toEqual([]);
  });
});
