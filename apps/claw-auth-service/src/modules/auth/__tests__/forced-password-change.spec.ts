import { type Mock, vi } from 'vitest';
import { HttpStatus } from '@nestjs/common';
import {
  PASSWORD_CHANGE_ALLOWED_KEY,
  PASSWORD_CHANGE_REQUIRED_TTL_SECONDS,
  PasswordChangeRequiredException,
} from '@claw/shared-auth';

import { signAccessToken } from '@common/utilities';
import { AppConfig } from '../../../app/config/app.config';
import { UserRole, UserStatus } from '../../../common/enums';
import { type RedisService } from '../../../infrastructure/redis/redis.service';
import { classifyAbuseSignal } from '../../abuse-defense/utilities/abuse-signal-classifier.utility';
import { type AbuseSignalService } from '../../abuse-defense/services/abuse-signal.service';
import { type UsersRepository } from '../../users/repositories/users.repository';
import { UsersController } from '../../users/controllers/users.controller';
import { PasswordChangeMarkerService } from '../../users/services/password-change-marker.service';
import { AuthController } from '../controllers/auth.controller';
import { SessionClientKind } from '../enums/session-client-kind.enum';
import { TokenSessionManager } from '../managers/token-session.manager';
import { type AuthRepository } from '../repositories/auth.repository';
import { type AccountBanGateService } from '../services/account-ban-gate.service';
import { SessionRevocationCacheService } from '../services/session-revocation-cache.service';
import { type UserPresenceService } from '../services/user-presence.service';
import { createDefaultSettingsReader } from '../../tunable-settings/__tests__/support/settings-reader.helper';

vi.mock('@common/utilities', () => ({
  signAccessToken: vi.fn().mockReturnValue('access-token'),
  signRefreshToken: vi.fn().mockReturnValue('raw-refresh-token'),
}));

const account = (mustChangePassword: boolean) => ({
  id: 'user-1',
  email: 'user@example.com',
  role: UserRole.USER,
  status: UserStatus.ACTIVE,
  mustChangePassword,
});

beforeEach(() => {
  vi.mocked(signAccessToken).mockClear();
  vi.spyOn(AppConfig, 'get').mockReturnValue({
    JWT_SECRET: 'test-secret-key-that-is-long-enough',
    JWT_ACCESS_EXPIRY: '15m',
    JWT_REFRESH_EXPIRY: '7d',
  } as ReturnType<typeof AppConfig.get>);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('forced password change: the access token (ADR-265)', () => {
  const claimsFor = async (mustChangePassword: boolean): Promise<Record<string, unknown>> => {
    const manager = new TokenSessionManager(
      {
        createSession: vi.fn().mockResolvedValue({ id: 'session-1' }),
      } as unknown as AuthRepository,
      { revoke: vi.fn() } as unknown as SessionRevocationCacheService,
      { assertNotBanned: vi.fn() } as unknown as AccountBanGateService,
      { touch: vi.fn() } as unknown as UserPresenceService,
      { record: vi.fn() } as unknown as AbuseSignalService,
      createDefaultSettingsReader(),
    );
    await manager.issue(account(mustChangePassword), { kind: SessionClientKind.WEB });
    return vi.mocked(signAccessToken).mock.calls[0]?.[0] as unknown as Record<string, unknown>;
  };

  it('carries the claim while a change is pending', async () => {
    await expect(claimsFor(true)).resolves.toMatchObject({ mustChangePassword: true });
  });

  it('carries no claim at all otherwise', async () => {
    await expect(claimsFor(false)).resolves.not.toHaveProperty('mustChangePassword');
  });
});

describe('forced password change: which auth routes stay open', () => {
  const openHandlers = (controller: { prototype: object }): string[] =>
    Object.entries(Object.getOwnPropertyDescriptors(controller.prototype))
      .filter(
        ([, descriptor]) =>
          typeof descriptor.value === 'function' &&
          Reflect.getMetadata(PASSWORD_CHANGE_ALLOWED_KEY, descriptor.value as object) === true,
      )
      .map(([name]) => name)
      .sort();

  it('opens sign-out and the own identity read, nothing else', () => {
    expect(openHandlers(AuthController)).toEqual(['logout', 'me']);
  });

  it('opens the own password change, nothing else', () => {
    expect(openHandlers(UsersController)).toEqual(['changeMyPassword']);
  });

  it('never opens a whole controller', () => {
    expect(Reflect.getMetadata(PASSWORD_CHANGE_ALLOWED_KEY, AuthController)).toBeUndefined();
    expect(Reflect.getMetadata(PASSWORD_CHANGE_ALLOWED_KEY, UsersController)).toBeUndefined();
  });
});

describe('forced password change: abuse counting', () => {
  // An open tab is refused on every poll. Counting that would suspend the account it protects.
  it('is never counted as a probe', () => {
    expect(
      classifyAbuseSignal(new PasswordChangeRequiredException(), HttpStatus.FORBIDDEN),
    ).toBeNull();
  });
});

describe('forced password change: the markers', () => {
  const redisStub = (): { set: Mock; del: Mock } => ({
    set: vi.fn().mockResolvedValue(undefined),
    del: vi.fn().mockResolvedValue(undefined),
  });

  const cacheOn = (redis: { set: Mock; del: Mock }): SessionRevocationCacheService =>
    new SessionRevocationCacheService(redis as unknown as RedisService);

  it('marks a pending user with a short life', async () => {
    const redis = redisStub();

    await cacheOn(redis).requirePasswordChange(['user-1']);

    expect(redis.set).toHaveBeenCalledWith(
      'auth:password-change:required:user-1',
      '1',
      PASSWORD_CHANGE_REQUIRED_TTL_SECONDS,
    );
  });

  it('clears the user and frees the session in use for one token lifetime', async () => {
    const redis = redisStub();

    await cacheOn(redis).passwordChangeCompleted('user-1', 'session-1');

    expect(redis.del).toHaveBeenCalledWith('auth:password-change:required:user-1');
    expect(redis.set).toHaveBeenCalledWith('auth:password-change:satisfied:session-1', '1', 900);
  });

  it('never fails the password change when Redis is down', async () => {
    const redis = redisStub();
    redis.del.mockRejectedValue(new Error('down'));
    redis.set.mockRejectedValue(new Error('down'));

    await expect(
      cacheOn(redis).passwordChangeCompleted('user-1', 'session-1'),
    ).resolves.toBeUndefined();
    await expect(cacheOn(redis).requirePasswordChange(['user-1'])).resolves.toBeUndefined();
  });

  it('rewrites the marker of every pending user at boot', async () => {
    const requirePasswordChange = vi.fn().mockResolvedValue(undefined);
    const markers = new PasswordChangeMarkerService(
      {
        findIdsPendingPasswordChange: vi.fn().mockResolvedValue(['a', 'b']),
      } as unknown as UsersRepository,
      { requirePasswordChange } as unknown as SessionRevocationCacheService,
    );

    await markers.onModuleInit();

    expect(requirePasswordChange).toHaveBeenCalledWith(['a', 'b']);
  });

  it('does not crash boot when the database is not ready', async () => {
    const markers = new PasswordChangeMarkerService(
      {
        findIdsPendingPasswordChange: vi.fn().mockRejectedValue(new Error('db down')),
      } as unknown as UsersRepository,
      { requirePasswordChange: vi.fn() } as unknown as SessionRevocationCacheService,
    );

    await expect(markers.refresh()).resolves.toBeUndefined();
  });
});
