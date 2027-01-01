import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { ConnectRequestState } from '../../../../common/enums/connect-request-status.enum';
import { uid } from '../../../../infrastructure/database/prisma/__tests__/support/plugin-rows.helper';
import {
  connectSpecDatabase,
  specDatabaseUrl,
} from '../../../../infrastructure/database/prisma/__tests__/support/spec-database.helper';
import { type ConnectRequestRow, type OpenConnectInput } from '../../types/connect-request.types';
import { ConnectRequestsRepository } from '../connect-requests.repository';

const NOW = new Date('2026-05-01T00:00:00.000Z');
const LATER = new Date('2026-05-01T01:00:00.000Z');
const AFTER = new Date('2026-05-01T02:00:00.000Z');

describe.skipIf(!specDatabaseUrl)('ConnectRequestsRepository on PostgreSQL', () => {
  let close: () => Promise<void>;
  let repository: ConnectRequestsRepository;

  beforeAll(() => {
    const database = connectSpecDatabase();
    close = database.close;
    repository = new ConnectRequestsRepository(database.prisma);
  });

  afterAll(async () => close());

  const input = (overrides: Partial<OpenConnectInput> = {}): OpenConnectInput => ({
    userId: uid('user'),
    slug: 'github',
    conversationId: uid('chat'),
    messageId: null,
    surface: 'chat',
    reason: 'asked',
    expiresAt: LATER,
    ...overrides,
  });

  const status = async (row: ConnectRequestRow): Promise<string | undefined> =>
    (await repository.findOwned(row.userId, row.id))?.status;

  it('opens one card per ask, owner only, and reopens after it lapsed', async () => {
    const ask = input();

    const [first, second] = await Promise.all([
      repository.open(ask, NOW),
      repository.open(ask, NOW),
    ]);
    expect(second.id).toBe(first.id);
    expect(await repository.findOwned(uid('user'), first.id)).toBeNull();

    const reopened = await repository.open({ ...ask, expiresAt: new Date('2027-01-01') }, AFTER);
    expect(reopened.id).not.toBe(first.id);
    expect(await status(first)).toBe(ConnectRequestState.EXPIRED);
  });

  it('decides once, only while open, and lists what is still pending', async () => {
    const userId = uid('user');
    const open = await repository.open(input({ userId }), NOW);
    const other = await repository.open(input({ userId, slug: 'jira' }), NOW);
    await repository.attachInstall(userId, open.id, 'install-1');

    expect((await repository.listPending(userId, NOW, 10)).map((row) => row.id)).toEqual(
      expect.arrayContaining([open.id, other.id]),
    );
    expect(
      (await repository.listPending(userId, NOW, 10, open.conversationId)).map((row) => row.id),
    ).toEqual([open.id]);

    const decision = {
      id: open.id,
      userId,
      now: NOW,
      status: ConnectRequestState.DECLINED,
      neverSuggest: false,
    };
    expect(await repository.decide({ ...decision, userId: uid('user') })).toBe(false);
    expect(await repository.decide(decision)).toBe(true);
    expect(await repository.decide(decision)).toBe(false);
    expect(await repository.findOwned(userId, open.id)).toMatchObject({
      status: ConnectRequestState.DECLINED,
      installId: 'install-1',
      pendingKey: null,
      decidedAt: NOW,
    });
    expect(await repository.decide({ ...decision, id: other.id, now: AFTER, installId: 'x' })).toBe(
      false,
    );
  });

  it('connects every open card of the platforms and expires only lapsed ones', async () => {
    const userId = uid('user');
    const github = await repository.open(input({ userId }), NOW);
    const jira = await repository.open(input({ userId, slug: 'jira' }), NOW);

    const changed = await repository.markConnectedForSlugs(
      userId,
      new Map([
        ['github', 'install-9'],
        ['nothing', 'install-0'],
      ]),
      NOW,
    );
    expect(changed).toBe(1);
    expect(await repository.findOwned(userId, github.id)).toMatchObject({
      status: ConnectRequestState.CONNECTED,
      installId: 'install-9',
    });

    await repository.markExpired(userId, jira.id, NOW);
    expect(await status(jira)).toBe(ConnectRequestState.PENDING);
    await repository.markExpired(userId, jira.id, AFTER);
    expect(await status(jira)).toBe(ConnectRequestState.EXPIRED);
  });

  it('suppresses never anywhere and not now only in that chat, then deletes the user rows', async () => {
    const userId = uid('user');
    const never = await repository.open(input({ userId, slug: 'never' }), NOW);
    const notNow = await repository.open(input({ userId, slug: 'not-now' }), NOW);
    const answer = { userId, now: NOW, status: ConnectRequestState.DECLINED };
    await repository.decide({ ...answer, id: never.id, neverSuggest: true });
    await repository.decide({ ...answer, id: notNow.id });

    expect([...(await repository.suppressedSlugs(userId))]).toEqual(['never']);
    expect([...(await repository.suppressedSlugs(userId, notNow.conversationId))].sort()).toEqual([
      'never',
      'not-now',
    ]);
    expect(await repository.deleteAllForUser(userId)).toBe(2);
  });
});
