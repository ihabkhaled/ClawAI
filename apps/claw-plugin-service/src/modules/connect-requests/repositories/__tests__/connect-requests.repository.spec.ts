import { ConnectRequestState } from '../../../../common/enums/connect-request-status.enum';
import { NOW, rowOf, USER } from '../../__tests__/connect-fixtures';
import { ConnectRequestsRepository } from '../connect-requests.repository';

import { prismaDouble } from '../../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

function build() {
  const table = {
    findFirst: vi.fn().mockResolvedValue(null),
    findUnique: vi.fn().mockResolvedValue(null),
    findMany: vi.fn().mockResolvedValue([]),
    // The insert makes the row readable by its pending key, as the database would.
    createMany: vi.fn(async () => {
      table.findUnique.mockResolvedValue(rowOf());
      return { count: 1 };
    }),
    updateMany: vi.fn().mockResolvedValue({ count: 1 }),
    deleteMany: vi.fn().mockResolvedValue({ count: 2 }),
  };
  return {
    table,
    repository: new ConnectRequestsRepository(prismaDouble({ pluginConnectRequest: table })),
  };
}

const INPUT = {
  userId: USER,
  slug: 'git-host',
  conversationId: 'thread-1',
  messageId: 'message-1',
  surface: 'chat',
  reason: 'NEEDS_INSTALL',
  expiresAt: new Date(NOW.getTime() + 600_000),
};

describe('ConnectRequestsRepository', () => {
  it('reads by (id, user): another user finds nothing', async () => {
    const { table, repository } = build();

    await repository.findOwned('user-2', 'id-1');

    expect(table.findUnique).toHaveBeenCalledWith({ where: { id: 'id-1', userId: 'user-2' } });
  });

  it('opens one request under a unique pending key, and skips the insert when it already exists', async () => {
    const { table, repository } = build();

    await repository.open(INPUT, NOW);

    const data = (table.createMany.mock.calls as unknown[][])[0]?.[0] as {
      skipDuplicates: boolean;
      data: Array<{ pendingKey: string }>;
    };
    expect(data.skipDuplicates).toBe(true);
    expect(data.data[0]?.pendingKey).toMatch(/^[0-9a-f]{64}$/u);
  });

  it('returns the already-open request for a second ask (another lane, a retry)', async () => {
    const { table, repository } = build();
    table.findUnique.mockResolvedValue(rowOf());

    const row = await repository.open(INPUT, NOW);

    expect(row.id).toBe(rowOf().id);
    expect(table.createMany).not.toHaveBeenCalled();
  });

  it('closes a lapsed request so the key frees up, then opens a fresh one', async () => {
    const { table, repository } = build();
    table.findUnique.mockResolvedValue(rowOf({ expiresAt: new Date(NOW.getTime() - 1) }));

    await repository.open(INPUT, NOW);

    expect(table.updateMany).toHaveBeenCalledWith({
      where: { id: rowOf().id, status: ConnectRequestState.PENDING },
      data: { status: ConnectRequestState.EXPIRED, pendingKey: null },
    });
    expect(table.createMany).toHaveBeenCalledTimes(1);
  });

  it('decides only a PENDING, unlapsed request owned by the user', async () => {
    const { table, repository } = build();

    await repository.decide({
      id: 'id-1',
      userId: USER,
      now: NOW,
      status: ConnectRequestState.DECLINED,
      neverSuggest: true,
    });

    expect(table.updateMany).toHaveBeenCalledWith({
      where: {
        id: 'id-1',
        userId: USER,
        status: ConnectRequestState.PENDING,
        expiresAt: { gt: NOW },
      },
      data: {
        status: ConnectRequestState.DECLINED,
        pendingKey: null,
        decidedAt: NOW,
        neverSuggest: true,
      },
    });
  });

  it('reads the suppressed platforms of one user: "never" anywhere, "not now" in this conversation', async () => {
    const { table, repository } = build();
    table.findMany.mockResolvedValue([{ slug: 'a' }, { slug: 'b' }]);

    const slugs = await repository.suppressedSlugs(USER, 'thread-1');

    expect([...slugs]).toEqual(['a', 'b']);
    expect(table.findMany.mock.calls[0]?.[0].where).toEqual({
      userId: USER,
      OR: [{ neverSuggest: true }, { conversationId: 'thread-1', status: 'DECLINED' }],
    });
  });

  it('lists only open, unlapsed requests of the user', async () => {
    const { table, repository } = build();

    await repository.listPending(USER, NOW, 20, 'thread-1');

    expect(table.findMany.mock.calls[0]?.[0].where).toEqual({
      userId: USER,
      status: ConnectRequestState.PENDING,
      expiresAt: { gt: NOW },
      conversationId: 'thread-1',
    });
  });
});
