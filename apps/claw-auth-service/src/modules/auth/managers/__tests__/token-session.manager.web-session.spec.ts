import { type Mock, vi } from 'vitest';

import { SessionClientKind } from '../../enums/session-client-kind.enum';
import { SessionTerminationReason } from '../../../sessions/enums/session-termination-reason.enum';
import { type AbuseSignalService } from '../../../abuse-defense/services/abuse-signal.service';
import { type AuthRepository } from '../../repositories/auth.repository';
import { type AccountBanGateService } from '../../services/account-ban-gate.service';
import { type SessionRevocationCacheService } from '../../services/session-revocation-cache.service';
import { type UserPresenceService } from '../../services/user-presence.service';
import { TokenSessionManager } from '../token-session.manager';
import { createDefaultSettingsReader } from '../../../tunable-settings/__tests__/support/settings-reader.helper';

vi.mock('@claw/shared-utilities', () => ({
  hashBearerToken: vi.fn((token: string) => `digest:${token}`),
}));

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { get: vi.fn().mockReturnValue({ JWT_SECRET: 'test-secret-key-long-enough' }) },
}));

const session = {
  id: 'session-2',
  userId: 'user-1',
  familyId: 'family-1',
  clientKind: SessionClientKind.WEB,
  persistent: false,
};

describe('TokenSessionManager, browser session', () => {
  let repository: { findSessionByRefreshTokenHash: Mock; revokeSessionFamily: Mock };
  let revoke: Mock;
  let manager: TokenSessionManager;

  beforeEach(() => {
    repository = {
      findSessionByRefreshTokenHash: vi.fn().mockResolvedValue(session),
      revokeSessionFamily: vi.fn().mockResolvedValue(['session-1', 'session-2']),
    };
    revoke = vi.fn().mockResolvedValue(undefined);
    manager = new TokenSessionManager(
      repository as unknown as AuthRepository,
      { revoke } as unknown as SessionRevocationCacheService,
      {} as AccountBanGateService,
      {} as UserPresenceService,
      {} as AbuseSignalService,
      createDefaultSettingsReader(),
    );
  });

  it('reads "Remember me" from the session the token belongs to', async () => {
    await expect(manager.isPersistent('raw')).resolves.toBe(false);
    expect(repository.findSessionByRefreshTokenHash).toHaveBeenCalledWith('digest:raw');
  });

  it('an unknown token is never remembered', async () => {
    repository.findSessionByRefreshTokenHash.mockResolvedValue(null);

    await expect(manager.isPersistent('raw')).resolves.toBe(false);
  });

  it('sign-out ends the whole login, every tab included, and tells the other services', async () => {
    await expect(manager.revokeByRefreshToken('raw')).resolves.toEqual({
      userId: 'user-1',
      clientKind: SessionClientKind.WEB,
    });

    expect(repository.revokeSessionFamily).toHaveBeenCalledWith(
      'family-1',
      SessionTerminationReason.USER_LOGOUT,
    );
    expect(revoke).toHaveBeenCalledWith(['session-1', 'session-2']);
  });

  it('signing out an already ended login changes nothing and reports nothing', async () => {
    repository.revokeSessionFamily.mockResolvedValue([]);

    await expect(manager.revokeByRefreshToken('raw')).resolves.toBeNull();
  });

  it('signing out with an unknown token revokes nothing', async () => {
    repository.findSessionByRefreshTokenHash.mockResolvedValue(null);

    await expect(manager.revokeByRefreshToken('raw')).resolves.toBeNull();
    expect(repository.revokeSessionFamily).not.toHaveBeenCalled();
  });
});
