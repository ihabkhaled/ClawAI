import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppConfig } from '../../../../app/config/app.config';
import { UserRole, UserStatus } from '../../../../common/enums';
import { type RedisService } from '../../../../infrastructure/redis/redis.service';
import { SessionRevocationCacheService } from '../../../auth/services/session-revocation-cache.service';
import { type UsersRepository } from '../../repositories/users.repository';
import { PasswordChangeMarkerService } from '../password-change-marker.service';
import { UserAdminActionsService } from '../user-admin-actions.service';
import { UsersService } from '../users.service';

vi.mock('@common/utilities', () => ({
  hashPassword: vi.fn((plain: string) => Promise.resolve(`hash:${plain}`)),
  verifyPassword: vi.fn((hash: string, plain: string) => Promise.resolve(hash === `hash:${plain}`)),
}));

const ADMIN = 'admin-1';
const LONG_ENOUGH_MS = 60_000;

const user = {
  id: 'user-1',
  email: 'u@x.co',
  username: 'u',
  passwordHash: 'hash:Old-Pass1',
  role: UserRole.USER,
  status: UserStatus.ACTIVE,
  isSuperAdmin: false,
  roleId: null,
  mustChangePassword: false,
  languagePreference: 'EN',
};

/** What ioredis does with `maxRetriesPerRequest: null` while Redis is unreachable. */
const never = (): Promise<never> => new Promise<never>(() => {});

function build(redis: { set: ReturnType<typeof vi.fn>; del: ReturnType<typeof vi.fn> }) {
  const repository = {
    findById: vi.fn((id: string) =>
      Promise.resolve(
        id === ADMIN ? { ...user, id: ADMIN, role: UserRole.ADMIN, isSuperAdmin: true } : user,
      ),
    ),
    updateById: vi.fn().mockResolvedValue(user),
    revokeSessionsReturningIds: vi.fn().mockResolvedValue(['s1']),
    revokeOtherSessionsReturningIds: vi.fn().mockResolvedValue(['s-other']),
    findIdsPendingPasswordChange: vi.fn().mockResolvedValue(['user-1']),
  };
  const cache = new SessionRevocationCacheService(redis as unknown as RedisService);
  const rabbit = { publish: vi.fn().mockResolvedValue(undefined) };
  const outbox = { deleteAccount: vi.fn().mockResolvedValue(['s-web']) };
  const users = new UsersService(
    repository as unknown as UsersRepository,
    rabbit as never,
    { sendTemporaryPassword: vi.fn() } as never,
    {} as never,
    outbox,
    cache,
    {} as never,
    {} as never,
  );
  const admin = new UserAdminActionsService(
    repository as unknown as UsersRepository,
    users,
    cache,
    rabbit as never,
    {} as never,
    {} as never,
  );
  const marker = new PasswordChangeMarkerService(repository as unknown as UsersRepository, cache);
  return { users, admin, marker, repository, outbox };
}

async function settles(work: Promise<unknown>): Promise<boolean> {
  let done = false;
  void work.then(() => {
    done = true;
  });
  await vi.advanceTimersByTimeAsync(LONG_ENOUGH_MS);
  return done;
}

describe('a Redis outage never stands between an account and its revocation', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(AppConfig, 'get').mockReturnValue({ JWT_ACCESS_EXPIRY: '15m' } as ReturnType<
      typeof AppConfig.get
    >);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const down = () => build({ set: vi.fn(never), del: vi.fn(never) });

  it('admin set password revokes in the database and answers', async () => {
    const { admin, repository } = down();

    const work = admin.setPassword('user-1', { mode: 'GENERATE' }, ADMIN);

    await expect(settles(work)).resolves.toBe(true);
    expect(repository.revokeSessionsReturningIds).toHaveBeenCalledOnce();
  });

  it('temporary password revokes in the database and answers', async () => {
    const { users, repository } = down();

    const work = users.issueTemporaryPassword('user-1', ADMIN);

    await expect(settles(work)).resolves.toBe(true);
    expect(repository.revokeSessionsReturningIds).toHaveBeenCalledOnce();
  });

  it('own password change closes the other sessions and answers', async () => {
    const { users, repository } = down();

    const work = users.changePassword(
      'user-1',
      { currentPassword: 'Old-Pass1', newPassword: 'Brand-New-Pass9' },
      's-current',
    );

    await expect(settles(work)).resolves.toBe(true);
    expect(repository.revokeOtherSessionsReturningIds).toHaveBeenCalledOnce();
  });

  it('startup does not wait for the markers', async () => {
    const { marker } = down();

    await expect(settles(Promise.resolve(marker.onModuleInit()))).resolves.toBe(true);
  });

  it('self-deletion tells every service the old access token is dead', async () => {
    const set = vi.fn().mockResolvedValue(undefined);
    const { users } = build({ set, del: vi.fn() });

    await users.deleteOwnAccount('user-1', { currentPassword: 'Old-Pass1' });

    expect(set).toHaveBeenCalledWith('auth:revoked-session:s-web', '1', 900);
  });

  it('retries the "satisfied" marker once, and clears the required one even if it failed', async () => {
    let refusals = 1;
    const set = vi.fn((key: string) => {
      if (key.includes(':satisfied:') && refusals > 0) {
        refusals -= 1;
        return Promise.reject(new Error('READONLY'));
      }
      return Promise.resolve(undefined);
    });
    const del = vi.fn().mockResolvedValue(undefined);
    const { users } = build({ set, del });

    await users.changePassword(
      'user-1',
      { currentPassword: 'Old-Pass1', newPassword: 'Brand-New-Pass9' },
      's-current',
    );
    await vi.advanceTimersByTimeAsync(LONG_ENOUGH_MS);

    expect(del).toHaveBeenCalledWith('auth:password-change:required:user-1');
    const satisfied = set.mock.calls.filter(
      ([key]) => key === 'auth:password-change:satisfied:s-current',
    );
    expect(satisfied).toHaveLength(2);
  });

  it('takes back a marker written for someone who changed their password meanwhile', async () => {
    const del = vi.fn().mockResolvedValue(undefined);
    const { marker, repository } = build({ set: vi.fn().mockResolvedValue(undefined), del });
    repository.findIdsPendingPasswordChange
      .mockResolvedValueOnce(['user-1', 'still-pending'])
      .mockResolvedValueOnce(['still-pending']);

    await marker.refresh();

    expect(del).toHaveBeenCalledOnce();
    expect(del).toHaveBeenCalledWith('auth:password-change:required:user-1');
  });
});
