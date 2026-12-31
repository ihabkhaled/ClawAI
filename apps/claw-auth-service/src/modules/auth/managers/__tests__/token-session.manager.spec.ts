import { type Mock, vi } from 'vitest';
import {
  InvalidRefreshTokenException,
  SessionTerminatedException,
} from '../../../../common/errors';
import { UserRole, UserStatus } from '../../../../common/enums';
import { SessionClientKind } from '../../enums/session-client-kind.enum';
import { type AuthRepository } from '../../repositories/auth.repository';
import { type AbuseSignalService } from '../../../abuse-defense/services/abuse-signal.service';
import { AbuseSignalCode } from '../../../abuse-defense/enums/abuse-signal-code.enum';
import { TokenSessionManager } from '../token-session.manager';
import { type SessionRevocationCacheService } from '../../services/session-revocation-cache.service';
import { type AccountBanGateService } from '../../services/account-ban-gate.service';
import { type UserPresenceService } from '../../services/user-presence.service';
import {
  createDefaultSettingsReader,
  createSettingsReader,
  storedRow,
} from '../../../tunable-settings/__tests__/support/settings-reader.helper';

vi.mock('@common/utilities', () => ({
  signAccessToken: vi.fn().mockReturnValue('access-token'),
  signRefreshToken: vi.fn().mockReturnValue('raw-refresh-token'),
}));

vi.mock('@claw/shared-utilities', () => ({
  hashBearerToken: vi.fn().mockReturnValue('refresh-digest'),
}));

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    get: vi.fn().mockReturnValue({
      JWT_SECRET: 'test-secret-key-that-is-long-enough',
      JWT_ACCESS_EXPIRY: '15m',
      JWT_REFRESH_EXPIRY: '7d',
    }),
  },
}));

const userFixture = {
  id: 'user-1',
  email: 'user@example.com',
  role: UserRole.USER,
  status: UserStatus.ACTIVE,
  mustChangePassword: false,
};

const sessionFixture = {
  id: 'session-1',
  userId: userFixture.id,
  refreshTokenHash: 'refresh-digest',
  familyId: 'family-1',
  clientKind: SessionClientKind.VSCODE,
  clientName: 'VS Code',
  persistent: true,
  usedAt: null,
  revokedAt: null,
  replacedBySessionId: null,
  expiresAt: new Date('2099-01-01T00:00:00.000Z'),
  createdAt: new Date('2026-07-27T00:00:00.000Z'),
  updatedAt: new Date('2026-07-27T00:00:00.000Z'),
};

describe('TokenSessionManager', () => {
  let repository: {
    createSession: Mock;
    findSessionByRefreshTokenHash: Mock;
    findSessionById: Mock;
    findUserById: Mock;
    rotateSession: Mock;
    revokeSessionFamily: Mock;
  };
  let manager: TokenSessionManager;
  let revocationCache: { revoke: ReturnType<typeof vi.fn> };
  let banGate: { assertNotBanned: Mock };
  let presence: { touch: Mock };
  let abuseRecord: Mock;

  beforeEach(() => {
    repository = {
      createSession: vi.fn().mockResolvedValue(sessionFixture),
      findSessionByRefreshTokenHash: vi.fn(),
      findSessionById: vi.fn(),
      findUserById: vi.fn().mockResolvedValue(userFixture),
      rotateSession: vi.fn().mockResolvedValue({
        ...sessionFixture,
        id: 'session-2',
      }),
      revokeSessionFamily: vi.fn().mockResolvedValue(['session-1']),
    };
    revocationCache = { revoke: vi.fn().mockResolvedValue(undefined) };
    banGate = { assertNotBanned: vi.fn().mockResolvedValue(undefined) };
    presence = { touch: vi.fn().mockResolvedValue(true) };
    abuseRecord = vi.fn().mockResolvedValue(undefined);
    manager = new TokenSessionManager(
      repository as unknown as AuthRepository,
      revocationCache as unknown as SessionRevocationCacheService,
      banGate as unknown as AccountBanGateService,
      presence as unknown as UserPresenceService,
      { record: abuseRecord } as unknown as AbuseSignalService,
      createDefaultSettingsReader(),
    );
  });

  it('stores only the refresh-token digest and binds the access token to the session', async () => {
    const result = await manager.issue(userFixture, {
      kind: SessionClientKind.VSCODE,
      name: 'VS Code',
    });

    expect(repository.createSession).toHaveBeenCalledWith(
      expect.objectContaining({
        refreshTokenHash: 'refresh-digest',
        clientKind: SessionClientKind.VSCODE,
      }),
    );
    expect(repository.createSession.mock.calls[0]?.[0]).not.toHaveProperty('refreshToken');
    expect(repository.createSession.mock.calls[0]?.[0].refreshTokenHash).not.toContain(
      result.refreshToken,
    );
    expect(result).toEqual({
      accessToken: 'access-token',
      refreshToken: 'raw-refresh-token',
      expiresIn: 900,
      refreshExpiresIn: 604_800,
      tokenType: 'Bearer',
    });
  });

  it('rotates an unused refresh token in one repository operation', async () => {
    repository.findSessionByRefreshTokenHash.mockResolvedValue(sessionFixture);

    const result = await manager.rotate('raw-refresh-token');

    expect(repository.rotateSession).toHaveBeenCalledWith(
      expect.objectContaining({
        currentSessionId: sessionFixture.id,
        replacement: expect.objectContaining({
          familyId: sessionFixture.familyId,
          refreshTokenHash: 'refresh-digest',
        }),
      }),
    );
    expect(result.accessToken).toBe('access-token');
  });

  it('revokes the token family when a used refresh token is replayed after the grace window', async () => {
    repository.findSessionByRefreshTokenHash.mockResolvedValue({
      ...sessionFixture,
      usedAt: new Date(Date.now() - 31_000),
    });

    await expect(manager.rotate('raw-refresh-token')).rejects.toThrow(InvalidRefreshTokenException);
    expect(repository.revokeSessionFamily).toHaveBeenCalledWith(
      sessionFixture.familyId,
      'TOKEN_REUSE',
    );
  });

  // ADR-233: a replayed token is evidence about a THEFT. It revokes the family and is flagged for an
  // administrator as an UNCOUNTED signal; it is never reported as something that can suspend the owner.
  it('flags a replay after the grace window as TOKEN_REUSE for the token owner, and still revokes the family', async () => {
    repository.findSessionByRefreshTokenHash.mockResolvedValue({
      ...sessionFixture,
      usedAt: new Date(Date.now() - 31_000),
    });

    await expect(manager.rotate('raw-refresh-token')).rejects.toThrow(InvalidRefreshTokenException);
    expect(repository.revokeSessionFamily).toHaveBeenCalledWith(
      sessionFixture.familyId,
      'TOKEN_REUSE',
    );
    expect(abuseRecord).toHaveBeenCalledTimes(1);
    expect(abuseRecord).toHaveBeenCalledWith({
      userId: sessionFixture.userId,
      code: AbuseSignalCode.TOKEN_REUSE,
      source: 'auth.refresh',
    });
  });

  it('does not flag a replay inside the grace window (two tabs are not a theft)', async () => {
    repository.findSessionByRefreshTokenHash.mockResolvedValue({
      ...sessionFixture,
      usedAt: new Date(Date.now() - 2_000),
    });

    await manager.rotate('raw-refresh-token');
    expect(abuseRecord).not.toHaveBeenCalled();
  });

  it('does not flag an expired token that is merely presented late', async () => {
    repository.findSessionByRefreshTokenHash.mockResolvedValue({
      ...sessionFixture,
      expiresAt: new Date('2020-01-01T00:00:00.000Z'),
    });

    await expect(manager.rotate('raw-refresh-token')).rejects.toThrow(InvalidRefreshTokenException);
    expect(abuseRecord).not.toHaveBeenCalled();
  });

  it('revokes the token family when the refresh token is expired', async () => {
    repository.findSessionByRefreshTokenHash.mockResolvedValue({
      ...sessionFixture,
      expiresAt: new Date('2020-01-01T00:00:00.000Z'),
    });

    await expect(manager.rotate('raw-refresh-token')).rejects.toThrow(InvalidRefreshTokenException);
    expect(repository.revokeSessionFamily).toHaveBeenCalledWith(
      sessionFixture.familyId,
      'TOKEN_REUSE',
    );
  });

  // Two tabs (or VS Code windows) refreshing together, or a client whose
  // refresh response was lost, present the same token twice. That used to
  // revoke the family and sign the user out everywhere.
  it('gives a token reused within the grace window a sibling instead of revoking', async () => {
    repository.findSessionByRefreshTokenHash.mockResolvedValue({
      ...sessionFixture,
      usedAt: new Date(Date.now() - 2_000),
    });

    const result = await manager.rotate('raw-refresh-token');

    expect(result.refreshToken).toBe('raw-refresh-token');
    expect(repository.revokeSessionFamily).not.toHaveBeenCalled();
    expect(repository.rotateSession).not.toHaveBeenCalled();
    expect(repository.createSession).toHaveBeenCalledWith(
      expect.objectContaining({ familyId: sessionFixture.familyId, persistent: true }),
    );
  });

  it('recovers when a concurrent rotation of the same token won the race', async () => {
    repository.findSessionByRefreshTokenHash.mockResolvedValue(sessionFixture);
    repository.rotateSession.mockResolvedValue(null);
    repository.findSessionById.mockResolvedValue({ ...sessionFixture, usedAt: new Date() });

    await expect(manager.rotate('raw-refresh-token')).resolves.toMatchObject({
      tokenType: 'Bearer',
    });
    expect(repository.revokeSessionFamily).not.toHaveBeenCalled();
    expect(repository.createSession).toHaveBeenCalledWith(
      expect.objectContaining({ familyId: sessionFixture.familyId }),
    );
  });

  it('revokes when the race was lost to a logout, not to another rotation', async () => {
    repository.findSessionByRefreshTokenHash.mockResolvedValue(sessionFixture);
    repository.rotateSession.mockResolvedValue(null);
    repository.findSessionById.mockResolvedValue({ ...sessionFixture, revokedAt: new Date() });

    await expect(manager.rotate('raw-refresh-token')).rejects.toThrow(InvalidRefreshTokenException);
    expect(repository.revokeSessionFamily).toHaveBeenCalledWith(
      sessionFixture.familyId,
      'TOKEN_REUSE',
    );
    expect(repository.createSession).not.toHaveBeenCalled();
  });

  it('never grants grace to a revoked token, however recently it was used', async () => {
    repository.findSessionByRefreshTokenHash.mockResolvedValue({
      ...sessionFixture,
      usedAt: new Date(),
      revokedAt: new Date(),
    });

    await expect(manager.rotate('raw-refresh-token')).rejects.toThrow(InvalidRefreshTokenException);
    expect(repository.createSession).not.toHaveBeenCalled();
  });

  it('never grants grace to a suspended account', async () => {
    repository.findSessionByRefreshTokenHash.mockResolvedValue({
      ...sessionFixture,
      usedAt: new Date(),
    });
    repository.findUserById.mockResolvedValue({ ...userFixture, status: UserStatus.SUSPENDED });

    await expect(manager.rotate('raw-refresh-token')).rejects.toThrow(InvalidRefreshTokenException);
    expect(repository.createSession).not.toHaveBeenCalled();
  });

  // "Remember me" off: 12 h, sliding, and kept through every rotation.
  it('issues a short session when remember me is off and keeps it short on rotation', async () => {
    const issued = await manager.issue(userFixture, {
      kind: SessionClientKind.WEB,
      persistent: false,
    });
    expect(issued.refreshExpiresIn).toBe(12 * 60 * 60);
    expect(repository.createSession).toHaveBeenCalledWith(
      expect.objectContaining({ persistent: false }),
    );

    repository.findSessionByRefreshTokenHash.mockResolvedValue({
      ...sessionFixture,
      persistent: false,
    });
    const rotated = await manager.rotate('raw-refresh-token');
    expect(rotated.refreshExpiresIn).toBe(12 * 60 * 60);
    expect(repository.rotateSession).toHaveBeenCalledWith(
      expect.objectContaining({ replacement: expect.objectContaining({ persistent: false }) }),
    );
  });

  it('keeps the long lifetime when remember me is on or not sent', async () => {
    const remembered = await manager.issue(userFixture, {
      kind: SessionClientKind.WEB,
      persistent: true,
    });
    const legacy = await manager.issue(userFixture, { kind: SessionClientKind.VSCODE });

    expect(remembered.refreshExpiresIn).toBe(604_800);
    expect(legacy.refreshExpiresIn).toBe(604_800);
  });

  it('rejects a refresh token no session was ever issued for', async () => {
    repository.findSessionByRefreshTokenHash.mockResolvedValue(null);

    await expect(manager.rotate('unknown-refresh-token')).rejects.toThrow(
      InvalidRefreshTokenException,
    );
    expect(repository.revokeSessionFamily).not.toHaveBeenCalled();
    expect(repository.rotateSession).not.toHaveBeenCalled();
  });

  it('revokes the token family when the account is no longer active', async () => {
    repository.findSessionByRefreshTokenHash.mockResolvedValue(sessionFixture);
    repository.findUserById.mockResolvedValue({
      ...userFixture,
      status: UserStatus.SUSPENDED,
    });

    await expect(manager.rotate('raw-refresh-token')).rejects.toThrow(InvalidRefreshTokenException);
    expect(repository.revokeSessionFamily).toHaveBeenCalledWith(
      sessionFixture.familyId,
      'ACCOUNT_DEACTIVATED',
    );
    expect(repository.rotateSession).not.toHaveBeenCalled();
  });

  // A rejected rotation is the one path a client sees verbatim, so it must not
  // echo the credential it was handed back to the caller or into a log line.
  it('never echoes the presented refresh token when it rejects the rotation', async () => {
    const presented = 'presented-refresh-token-that-must-not-leak';
    repository.findSessionByRefreshTokenHash.mockResolvedValue({
      ...sessionFixture,
      usedAt: new Date(Date.now() - 60_000),
    });

    const failure = await manager.rotate(presented).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(InvalidRefreshTokenException);
    expect(String(failure)).not.toContain(presented);
    expect(JSON.stringify((failure as InvalidRefreshTokenException).getResponse())).not.toContain(
      presented,
    );
    expect(JSON.stringify(repository.revokeSessionFamily.mock.calls)).not.toContain(presented);
  });

  it('ends the whole login on logout, so a just-used refresh token cannot bring it back', async () => {
    const used = { ...sessionFixture, id: 'session-0', usedAt: new Date() };
    const rows = [used, sessionFixture].map((row) => ({ ...row, revokedAt: null as Date | null }));
    repository.findSessionById.mockImplementation(async (id: string) =>
      rows.find((row) => row.id === id),
    );
    repository.findSessionByRefreshTokenHash.mockImplementation(async () => rows[0]);
    repository.revokeSessionFamily.mockImplementation(async (familyId: string) => {
      const open = rows.filter((row) => row.familyId === familyId && row.revokedAt === null);
      for (const row of open) row.revokedAt = new Date();
      return open.map((row) => row.id);
    });

    await manager.revokeCurrent(userFixture.id, sessionFixture.id);

    expect(repository.revokeSessionFamily).toHaveBeenCalledWith('family-1', 'USER_LOGOUT');
    expect(revocationCache.revoke).toHaveBeenCalledWith(['session-0', 'session-1']);
    await expect(manager.rotate('the token used a second ago')).rejects.toThrow();
    expect(repository.createSession).not.toHaveBeenCalled();
  });

  it.each([
    ['a rotation', null],
    ['a sibling', new Date()],
  ])('ends the family when a logout landed during %s', async (_name, usedAt) => {
    repository.findSessionByRefreshTokenHash.mockResolvedValue({ ...sessionFixture, usedAt });
    repository.findSessionById.mockResolvedValue({
      ...sessionFixture,
      revokedAt: new Date(),
      terminationReason: 'USER_LOGOUT',
    });

    await expect(manager.rotate('raw')).rejects.toThrow(SessionTerminatedException);
    expect(repository.revokeSessionFamily).toHaveBeenCalledWith('family-1', 'USER_LOGOUT');
  });

  it('never ends the login of another user', async () => {
    repository.findSessionById.mockResolvedValue(sessionFixture);
    await manager.revokeCurrent('user-2', sessionFixture.id);
    expect(repository.revokeSessionFamily).not.toHaveBeenCalled();
  });

  // Rule 76: the grace window and the session-only lifetime are registry settings, read through the cached
  // reader, with the old constants as their seeded defaults.
  describe('reads its numbers from the settings registry', () => {
    const REGISTRY_DOWN = new Error('registry down');

    async function managerWith(
      rows: ReturnType<typeof storedRow>[] | Error,
    ): Promise<TokenSessionManager> {
      const reader = createSettingsReader(async () => {
        if (rows instanceof Error) {
          throw rows;
        }
        return rows;
      });
      await reader.refresh();
      return new TokenSessionManager(
        repository as unknown as AuthRepository,
        revocationCache as unknown as SessionRevocationCacheService,
        banGate as unknown as AccountBanGateService,
        presence as unknown as UserPresenceService,
        { record: abuseRecord } as unknown as AbuseSignalService,
        reader,
      );
    }

    it('a stored 60 s grace gives a token used 45 s ago a sibling', async () => {
      const custom = await managerWith([storedRow('auth.refreshReuseGraceMs', '60000')]);
      repository.findSessionByRefreshTokenHash.mockResolvedValue({
        ...sessionFixture,
        usedAt: new Date(Date.now() - 45_000),
      });

      await custom.rotate('raw-refresh-token');

      expect(repository.revokeSessionFamily).not.toHaveBeenCalled();
      expect(repository.createSession).toHaveBeenCalled();
    });

    it('a stored 0 grace revokes a token used 2 s ago', async () => {
      const custom = await managerWith([storedRow('auth.refreshReuseGraceMs', '0')]);
      repository.findSessionByRefreshTokenHash.mockResolvedValue({
        ...sessionFixture,
        usedAt: new Date(Date.now() - 2_000),
      });

      await expect(custom.rotate('raw-refresh-token')).rejects.toThrow(
        InvalidRefreshTokenException,
      );
      expect(repository.revokeSessionFamily).toHaveBeenCalled();
    });

    it('falls back to the 30 s default when the registry cannot be read', async () => {
      const custom = await managerWith(REGISTRY_DOWN);
      repository.findSessionByRefreshTokenHash.mockResolvedValue({
        ...sessionFixture,
        usedAt: new Date(Date.now() - 45_000),
      });

      await expect(custom.rotate('raw-refresh-token')).rejects.toThrow(
        InvalidRefreshTokenException,
      );

      repository.findSessionByRefreshTokenHash.mockResolvedValue({
        ...sessionFixture,
        usedAt: new Date(Date.now() - 2_000),
      });
      await expect(custom.rotate('raw-refresh-token')).resolves.toBeDefined();
    });

    it('a stored session-only lifetime of 2 h applies to a login without remember me', async () => {
      const custom = await managerWith([storedRow('auth.sessionOnlyRefreshTtlSeconds', '7200')]);

      const issued = await custom.issue(userFixture, {
        kind: SessionClientKind.WEB,
        persistent: false,
      });

      expect(issued.refreshExpiresIn).toBe(7_200);
    });

    it('a stored session-only lifetime never touches a remember-me login', async () => {
      const custom = await managerWith([storedRow('auth.sessionOnlyRefreshTtlSeconds', '7200')]);

      const issued = await custom.issue(userFixture, { kind: SessionClientKind.WEB });

      expect(issued.refreshExpiresIn).toBe(604_800);
    });

    it('falls back to the 12 h default when the registry cannot be read', async () => {
      const custom = await managerWith(REGISTRY_DOWN);

      const issued = await custom.issue(userFixture, {
        kind: SessionClientKind.WEB,
        persistent: false,
      });

      expect(issued.refreshExpiresIn).toBe(12 * 60 * 60);
    });
  });
});
