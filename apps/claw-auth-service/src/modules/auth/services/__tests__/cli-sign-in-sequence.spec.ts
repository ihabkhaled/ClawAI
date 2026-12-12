import { type Mock, vi } from 'vitest';
import { ClientSurface, EventPattern } from '@claw/shared-types';
import type { RabbitMQService } from '@claw/shared-rabbitmq';

import { signAccessToken } from '@common/utilities';
import { UserRole, UserStatus } from '../../../../common/enums';
import { type RedisService } from '../../../../infrastructure/redis/redis.service';
import { type AbuseSignalService } from '../../../abuse-defense/services/abuse-signal.service';
import { AUTH_RATE_LIMIT_POLICIES } from '../../constants/auth-rate-limit.constants';
import { loginSchema, loginSessionClient } from '../../dto/login.dto';
import { vscodeAuthorizationInitSchema } from '../../dto/vscode-authorization.dto';
import { AuthRateLimitPolicy } from '../../enums/auth-rate-limit-policy.enum';
import { SessionClientKind } from '../../enums/session-client-kind.enum';
import { TokenSessionManager } from '../../managers/token-session.manager';
import { type AuthRepository } from '../../repositories/auth.repository';
import { type AuthRateLimitRepository } from '../../repositories/auth-rate-limit.repository';
import { createPkceChallenge } from '../../utilities/vscode-authorization.utility';
import { type AccountBanGateService } from '../account-ban-gate.service';
import { AuthRateLimitService } from '../auth-rate-limit.service';
import { type SessionRevocationCacheService } from '../session-revocation-cache.service';
import { type UserPresenceService } from '../user-presence.service';
import { VscodeAuthorizationService } from '../vscode-authorization.service';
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
    get: () => ({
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

/**
 * The headless CLI's exact sign-in (apps/claw-coding-agent headless-sign-in.ts):
 * a password login labelled CLI, then authorize/init WITHOUT a client kind,
 * approve with the password session's token, exchange, and end the password
 * session. The session that stays must be a CLI one, never VS Code or web.
 */
describe('the headless CLI sign-in sequence', () => {
  let sessions: Array<Record<string, unknown>>;
  let presence: { touch: Mock };
  let publish: Mock;
  let tokens: TokenSessionManager;
  let authorization: VscodeAuthorizationService;

  beforeEach(() => {
    vi.mocked(signAccessToken).mockClear();
    sessions = [];
    presence = { touch: vi.fn().mockResolvedValue(true) };
    publish = vi.fn().mockResolvedValue(undefined);
    const repository = {
      findUserById: vi.fn().mockResolvedValue(user),
      createSession: vi.fn(async (input: Record<string, unknown>) => {
        sessions.push(input);
        return { ...input, id: `session-${String(sessions.length)}` };
      }),
    } as unknown as AuthRepository;
    tokens = new TokenSessionManager(
      repository,
      { revoke: vi.fn() } as unknown as SessionRevocationCacheService,
      { assertNotBanned: vi.fn() } as unknown as AccountBanGateService,
      presence as unknown as UserPresenceService,
      { record: vi.fn() } as unknown as AbuseSignalService,
      createDefaultSettingsReader(),
    );
    const values = new Map<string, string>();
    authorization = new VscodeAuthorizationService(
      {
        set: vi.fn(async (key: string, value: string) => {
          values.set(key, value);
        }),
        get: vi.fn(async (key: string) => values.get(key) ?? null),
        getClient: () => ({
          getdel: async (key: string) => {
            const value = values.get(key) ?? null;
            values.delete(key);
            return value;
          },
        }),
      } as unknown as RedisService,
      repository,
      tokens,
      { publish } as unknown as RabbitMQService,
    );
  });

  const claimOf = (call: number): unknown =>
    (vi.mocked(signAccessToken).mock.calls[call]?.[0] as unknown as Record<string, unknown>)[
      'clientSurface'
    ];

  /** Runs the sequence for a password login carrying `label`; returns the approver's claim. */
  const signIn = async (label: Record<string, string>): Promise<unknown> => {
    const login = loginSchema.parse({
      email: user.email,
      password: 'secret-password',
      ...label,
    });
    await tokens.issue(user, loginSessionClient(login));
    const approver = claimOf(0) as ClientSurface;
    const verifier = 'v'.repeat(43);
    const init = vscodeAuthorizationInitSchema.parse({
      callbackUri: 'vscode://clawai.clawai-coding-agent/auth/callback',
      state: 's'.repeat(43),
      codeChallenge: createPkceChallenge(verifier),
      clientName: 'ClawAI headless runner',
    });
    const { requestId } = await authorization.initialize(init);
    const approval = await authorization.approve(requestId, user.id, approver);
    const code = new URL(approval.redirectUri).searchParams.get('code') ?? '';
    await authorization.exchange(code, verifier);
    return approver;
  };

  it('keeps the surviving session a CLI session, because the approving login is one', async () => {
    const approver = await signIn({ clientKind: 'CLI', clientName: 'ClawAI headless runner' });

    expect(approver).toBe(ClientSurface.CLI);
    expect(sessions.map((session) => session['clientKind'])).toEqual([
      SessionClientKind.CLI,
      SessionClientKind.CLI,
    ]);
    expect(claimOf(1)).toBe(ClientSurface.CLI);
    // Unattended runs sign in this way too, so neither step puts a person online.
    expect(presence.touch).not.toHaveBeenCalled();
    expect(publish).toHaveBeenCalledWith(
      EventPattern.USER_LOGIN,
      expect.objectContaining({ client: ClientSurface.CLI }),
    );
  });

  it.each([[{ clientKind: 'VSCODE' }], [{}]])(
    'gives the extension session, never a web one, when the login said %o',
    async (label) => {
      await signIn(label);

      expect(sessions[1]?.['clientKind']).toBe(SessionClientKind.VSCODE);
    },
  );

  it('never lets a web approval make a web session out of an extension sign-in', async () => {
    await signIn({ clientKind: 'WEB' });

    expect(sessions[1]?.['clientKind']).toBe(SessionClientKind.VSCODE);
  });

  // An older server refuses the CLI label with a 400; the CLI then tries again.
  it('leaves room in the login budget for a refused label and the retry', async () => {
    const counts = new Map<string, number>();
    const limiter = new AuthRateLimitService({
      hit: async (key: string) => {
        counts.set(key, (counts.get(key) ?? 0) + 1);
        return { count: counts.get(key) ?? 0, ttlSeconds: 900 };
      },
      reset: async (key: string) => {
        counts.delete(key);
      },
      refund: async (key: string) => {
        counts.set(key, (counts.get(key) ?? 1) - 1);
      },
    } as unknown as AuthRateLimitRepository);
    const subject = { ip: '203.0.113.7', email: user.email };
    const allowed: boolean[] = [];
    // Ten headless sign-ins in one window: each has one refused label, then succeeds.
    for (let run = 0; run < 10; run += 1) {
      allowed.push((await limiter.consume(AuthRateLimitPolicy.LOGIN, subject)).allowed);
      allowed.push((await limiter.consume(AuthRateLimitPolicy.LOGIN, subject)).allowed);
      await limiter.settle(AuthRateLimitPolicy.LOGIN, subject);
    }

    expect(allowed.every(Boolean)).toBe(true);
    expect(
      AUTH_RATE_LIMIT_POLICIES.get(AuthRateLimitPolicy.LOGIN)?.[0]?.limit,
    ).toBeGreaterThanOrEqual(3);
  });
});
