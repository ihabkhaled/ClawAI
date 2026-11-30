import { type Mock, vi } from 'vitest';
import { ClientSurface } from '@claw/shared-types';

import { type PrismaService } from '../../../../infrastructure/database/prisma/prisma.service';
import { listUsersQuerySchema } from '../../dto/list-users-query.dto';
import { toAdminUser } from '../../service.utilities/to-admin-user.utility';
import { UsersRepository } from '../users.repository';

const NOW = new Date('2026-11-30T12:00:00.000Z');
const agoMinutes = (minutes: number): Date => new Date(NOW.getTime() - minutes * 60_000);

describe('admin users: which app is online', () => {
  let findMany: Mock;
  let count: Mock;
  let groupBy: Mock;
  let repository: UsersRepository;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    findMany = vi.fn().mockResolvedValue([]);
    count = vi.fn().mockResolvedValue(0);
    groupBy = vi.fn().mockResolvedValue([{ client: 'VSCODE', _count: { _all: 2 } }]);
    repository = new UsersRepository({
      user: { findMany, count },
      userClientPresence: { groupBy },
      $transaction: vi.fn(async (queries: Promise<unknown>[]) => Promise.all(queries)),
    } as unknown as PrismaService);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('accepts a client filter and refuses one it does not know', () => {
    expect(listUsersQuerySchema.parse({ client: 'CLI' }).client).toBe('CLI');
    expect(listUsersQuerySchema.safeParse({ client: 'JETBRAINS' }).success).toBe(false);
  });

  it('filters to the accounts seen on that client within the online window', async () => {
    await repository.findAll({ skip: 0, take: 20, filters: { client: ClientSurface.VSCODE } });

    expect(findMany.mock.calls[0]?.[0].where.clientPresences).toEqual({
      some: { client: 'VSCODE', lastSeenAt: { gte: agoMinutes(5) } },
    });
  });

  it('loads every client of each listed account', async () => {
    await repository.findAll({ skip: 0, take: 20 });

    expect(findMany.mock.calls[0]?.[0].include).toEqual({
      clientPresences: { select: { client: true, lastSeenAt: true } },
    });
  });

  it('counts the accounts online on each client, zero filled', async () => {
    await expect(repository.countOnlineByClient(NOW)).resolves.toEqual({
      WEB: 0,
      VSCODE: 2,
      CLI: 0,
      UNKNOWN: 0,
    });
    expect(groupBy).toHaveBeenCalledWith({
      by: ['client'],
      where: { lastSeenAt: { gte: agoMinutes(5) } },
      _count: { _all: true },
    });
  });

  it('reports each client with its last seen time and which are online now', () => {
    const view = toAdminUser(
      {
        id: 'u1',
        lastSeenAt: agoMinutes(1),
        bannedAt: null,
        bannedUntil: null,
        clientPresences: [
          { client: 'WEB', lastSeenAt: agoMinutes(180) },
          { client: 'CLI', lastSeenAt: agoMinutes(4) },
          { client: 'VSCODE', lastSeenAt: agoMinutes(1) },
        ],
      } as never,
      NOW,
    );

    expect(view.onlineClients).toEqual(['VSCODE', 'CLI']);
    expect(view.clientPresence).toEqual([
      { client: 'VSCODE', lastSeenAt: agoMinutes(1) },
      { client: 'CLI', lastSeenAt: agoMinutes(4) },
      { client: 'WEB', lastSeenAt: agoMinutes(180) },
    ]);
  });

  it('shows nothing online for an account read without its presence rows', () => {
    const view = toAdminUser(
      { id: 'u1', lastSeenAt: null, bannedAt: null, bannedUntil: null } as never,
      NOW,
    );

    expect(view.onlineClients).toEqual([]);
    expect(view.clientPresence).toEqual([]);
  });
});
