import { type Mock, vi } from 'vitest';
import { ClientSurface } from '@claw/shared-types';

import { signAccessToken } from '@common/utilities';
import { UserRole, UserStatus } from '../../../../common/enums';
import { type AbuseSignalService } from '../../../abuse-defense/services/abuse-signal.service';
import { SessionClientKind } from '../../enums/session-client-kind.enum';
import { type AuthRepository } from '../../repositories/auth.repository';
import { type AccountBanGateService } from '../../services/account-ban-gate.service';
import { type SessionRevocationCacheService } from '../../services/session-revocation-cache.service';
import { type UserPresenceService } from '../../services/user-presence.service';
import { TokenSessionManager } from '../token-session.manager';
import { createDefaultSettingsReader } from '../../../tunable-settings/__tests__/support/settings-reader.helper';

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

const user = {
  id: 'user-1',
  email: 'user@example.com',
  role: UserRole.USER,
  status: UserStatus.ACTIVE,
  mustChangePassword: false,
};

const sessionOf = (clientKind: SessionClientKind): Record<string, unknown> => ({
  id: 'session-1',
  userId: user.id,
  refreshTokenHash: 'refresh-digest',
  familyId: 'family-1',
  clientKind,
  clientName: 'client',
  persistent: true,
  usedAt: null,
  revokedAt: null,
  terminationReason: null,
  expiresAt: new Date('2099-01-01T00:00:00.000Z'),
});

describe('TokenSessionManager: client surface and presence', () => {
  let presence: { touch: Mock };
  let repository: Record<string, Mock>;
  let manager: TokenSessionManager;

  beforeEach(() => {
    vi.mocked(signAccessToken).mockClear();
    presence = { touch: vi.fn().mockResolvedValue(true) };
    repository = {
      createSession: vi.fn().mockResolvedValue({ id: 'session-1' }),
      findSessionByRefreshTokenHash: vi.fn(),
      findUserById: vi.fn().mockResolvedValue(user),
      rotateSession: vi.fn().mockResolvedValue({ id: 'session-2' }),
      findSessionById: vi.fn(),
      revokeSessionFamily: vi.fn().mockResolvedValue([]),
    };
    manager = new TokenSessionManager(
      repository as unknown as AuthRepository,
      { revoke: vi.fn() } as unknown as SessionRevocationCacheService,
      { assertNotBanned: vi.fn() } as unknown as AccountBanGateService,
      presence as unknown as UserPresenceService,
      { record: vi.fn() } as unknown as AbuseSignalService,
      createDefaultSettingsReader(),
    );
  });

  const signedClaim = (): unknown =>
    (vi.mocked(signAccessToken).mock.calls[0]?.[0] as unknown as Record<string, unknown>)[
      'clientSurface'
    ];

  it.each([
    [SessionClientKind.WEB, ClientSurface.WEB],
    [SessionClientKind.VSCODE, ClientSurface.VSCODE],
    [SessionClientKind.CLI, ClientSurface.CLI],
    [SessionClientKind.UNKNOWN, ClientSurface.UNKNOWN],
  ])('signs the %s session client into the access token', async (kind, surface) => {
    await manager.issue(user, { kind });

    expect(signedClaim()).toBe(surface);
  });

  it.each([SessionClientKind.WEB, SessionClientKind.VSCODE, SessionClientKind.UNKNOWN])(
    'a %s sign-in and refresh mark that client present',
    async (kind) => {
      await manager.issue(user, { kind });
      repository['findSessionByRefreshTokenHash']?.mockResolvedValue(sessionOf(kind));
      await manager.rotate('raw');

      expect(presence.touch.mock.calls).toEqual([
        [user.id, kind],
        [user.id, kind],
      ]);
    },
  );

  // The CLI also runs unattended (CI, runners, routines) and the server cannot
  // tell those apart, so only its heartbeat says a person is there.
  it('a CLI sign-in and refresh mark nobody online', async () => {
    await manager.issue(user, { kind: SessionClientKind.CLI });
    repository['findSessionByRefreshTokenHash']?.mockResolvedValue(
      sessionOf(SessionClientKind.CLI),
    );
    await manager.rotate('raw');

    expect(presence.touch).not.toHaveBeenCalled();
  });

  it('takes the client of a refresh from the stored session row', async () => {
    repository['findSessionByRefreshTokenHash']?.mockResolvedValue(
      sessionOf(SessionClientKind.VSCODE),
    );

    await manager.rotate('raw');

    expect(signedClaim()).toBe(ClientSurface.VSCODE);
  });
});
