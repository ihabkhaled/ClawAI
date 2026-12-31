import { type Mock, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { EventPattern } from '@claw/shared-types';
import { AuthService } from '../auth.service';
import { AuthManager } from '../../managers/auth.manager';
import {
  BusinessException,
  InvalidCredentialsException,
  InvalidRefreshTokenException,
} from '../../../../common/errors';
import { UserRole } from '../../../../common/enums';
import { SessionClientKind } from '../../enums/session-client-kind.enum';
import { EmailVerificationService } from '../email-verification.service';
import { RegistrationScreeningService } from '../../../anti-abuse/services/registration-screening.service';
import { LoginScreeningService } from '../../../anti-abuse/services/login-screening.service';

describe('AuthService', () => {
  let service: AuthService;
  let managerMock: {
    register: Mock;
    login: Mock;
    refresh: Mock;
    logout: Mock;
    getProfile: Mock;
    isPersistentSession: Mock;
    logoutByRefreshToken: Mock;
  };
  let rabbitMock: { publish: Mock };
  let sendForUser: Mock;
  let registrationScreening: { screen: Mock; recordSignup: Mock };
  let loginScreening: {
    assertAllowed: Mock;
    assertDeviceAllowed: Mock;
    recordFailure: Mock;
    recordSuccess: Mock;
  };
  const GRANTED = { device: null, trial: { grant: true, reason: 'GRANTED' } };

  beforeEach(async () => {
    registrationScreening = {
      screen: vi.fn().mockResolvedValue(GRANTED),
      recordSignup: vi.fn().mockResolvedValue(undefined),
    };
    loginScreening = {
      assertAllowed: vi.fn().mockResolvedValue(undefined),
      assertDeviceAllowed: vi.fn().mockResolvedValue(undefined),
      recordFailure: vi.fn().mockResolvedValue(undefined),
      recordSuccess: vi.fn().mockResolvedValue(undefined),
    };
    managerMock = {
      register: vi.fn(),
      login: vi.fn(),
      refresh: vi.fn(),
      logout: vi.fn(),
      getProfile: vi.fn(),
      isPersistentSession: vi.fn(),
      logoutByRefreshToken: vi.fn(),
    };
    rabbitMock = { publish: vi.fn().mockResolvedValue(null) };
    sendForUser = vi.fn().mockResolvedValue(undefined);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: AuthManager, useValue: managerMock },
        { provide: RabbitMQService, useValue: rabbitMock },
        { provide: EmailVerificationService, useValue: { sendForUser } },
        { provide: RegistrationScreeningService, useValue: registrationScreening },
        { provide: LoginScreeningService, useValue: loginScreening },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('register', () => {
    const account = {
      verificationRequired: true as const,
      user: { id: 'u1', email: 'new@example.com', role: UserRole.USER },
    };
    const dto = {
      email: 'new@example.com',
      password: 'Str0ngPass',
      firstName: 'Jane',
      lastName: 'Doe',
    };

    it('reports verificationEmailSent=true when the email goes out', async () => {
      managerMock.register.mockResolvedValue(account);

      const out = await service.register(dto);

      expect(out).toEqual({ ...account, verificationEmailSent: true });
      expect(sendForUser).toHaveBeenCalledWith('u1', 'new@example.com');
      expect(rabbitMock.publish).toHaveBeenCalledWith(
        EventPattern.USER_CREATED,
        expect.objectContaining({ userId: 'u1' }),
      );
    });

    // The account is complete; failing the request here would make the retry
    // answer DUPLICATE_ENTITY for an address the user already owns.
    it('keeps the account and reports verificationEmailSent=false when the email fails', async () => {
      managerMock.register.mockResolvedValue(account);
      sendForUser.mockRejectedValue(new Error('smtp down'));
      vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});

      const out = await service.register(dto);

      expect(out.verificationEmailSent).toBe(false);
      expect(rabbitMock.publish).toHaveBeenCalledWith(
        EventPattern.USER_CREATED,
        expect.objectContaining({ userId: 'u1' }),
      );
    });

    it('rethrows a manager refusal and publishes no USER_CREATED', async () => {
      managerMock.register.mockRejectedValue(new Error('taken'));

      await expect(service.register(dto)).rejects.toThrow('taken');
      expect(sendForUser).not.toHaveBeenCalled();
      const created = rabbitMock.publish.mock.calls.filter(
        (c) => c[0] === EventPattern.USER_CREATED,
      );
      expect(created).toHaveLength(0);
    });

    it('screens first and creates nothing when screening refuses', async () => {
      registrationScreening.screen.mockRejectedValue(
        new BusinessException('A bot check is required', 'BOT_CHECK_REQUIRED', 428),
      );

      await expect(service.register(dto)).rejects.toMatchObject({ code: 'BOT_CHECK_REQUIRED' });
      expect(managerMock.register).not.toHaveBeenCalled();
      expect(registrationScreening.recordSignup).not.toHaveBeenCalled();
    });

    it('hands the trial decision to account creation and records the sign-up', async () => {
      const origin = { ip: '203.0.113.9', countryCode: 'DE', userAgent: 'Mozilla/5.0' };
      const denied = { device: null, trial: { grant: false, reason: 'MISSING_DEVICE' } };
      registrationScreening.screen.mockResolvedValue(denied);
      managerMock.register.mockResolvedValue(account);

      await service.register(dto, origin);

      expect(registrationScreening.screen).toHaveBeenCalledWith(dto, origin);
      expect(managerMock.register).toHaveBeenCalledWith(dto, origin, false);
      expect(registrationScreening.recordSignup).toHaveBeenCalledWith(
        'u1',
        'new@example.com',
        denied,
        origin,
      );
    });
  });

  describe('login', () => {
    it('returns the manager result and publishes USER_LOGIN', async () => {
      const result = {
        accessToken: 'a',
        refreshToken: 'r',
        user: { id: 'u1', email: 'a@b', role: UserRole.OPERATOR },
      };
      managerMock.login.mockResolvedValue(result);

      const out = await service.login('a@b', 'p');

      expect(out).toBe(result);
      expect(managerMock.login).toHaveBeenCalledWith(
        'a@b',
        'p',
        { kind: SessionClientKind.UNKNOWN, name: 'Unknown client' },
        expect.any(Function),
      );
      expect(rabbitMock.publish).toHaveBeenCalledWith(
        EventPattern.USER_LOGIN,
        expect.objectContaining({ userId: 'u1', email: 'a@b' }),
      );
    });

    it('audits where the sign-in came from and which app it was', async () => {
      managerMock.login.mockResolvedValue({
        accessToken: 'a',
        refreshToken: 'r',
        user: { id: 'u1', email: 'a@b', role: UserRole.OPERATOR },
      });

      await service.login('a@b', 'p', {
        kind: SessionClientKind.CLI,
        origin: {
          ipAddress: '203.0.113.7',
          countryCode: null,
          userAgent: 'clawai-cli/1.0',
          os: null,
          browser: null,
          deviceKind: null,
        },
      });

      expect(rabbitMock.publish).toHaveBeenCalledWith(
        EventPattern.USER_LOGIN,
        expect.objectContaining({
          userId: 'u1',
          client: 'CLI',
          ipAddress: '203.0.113.7',
          userAgent: 'clawai-cli/1.0',
        }),
      );
    });

    it('rethrows manager errors and does not publish USER_LOGIN', async () => {
      managerMock.login.mockRejectedValue(new Error('bad creds'));
      await expect(service.login('a@b', 'wrong')).rejects.toThrow('bad creds');
      // structured logger may publish log.server events on failure;
      // assert ONLY that USER_LOGIN was not published
      const userLoginCalls = rabbitMock.publish.mock.calls.filter(
        (c) => c[0] === EventPattern.USER_LOGIN,
      );
      expect(userLoginCalls).toHaveLength(0);
    });

    it('passes client provenance to the manager', async () => {
      managerMock.login.mockResolvedValue({
        accessToken: 'a',
        refreshToken: 'r',
        user: { id: 'u1', email: 'a@b', role: UserRole.OPERATOR },
      });
      const client = {
        kind: SessionClientKind.VSCODE,
        name: 'ClawAI for VS Code',
      };

      await service.login('a@b', 'p', client);

      expect(managerMock.login).toHaveBeenCalledWith('a@b', 'p', client, expect.any(Function));
    });

    it('asks login screening first and never checks the password when it refuses', async () => {
      loginScreening.assertAllowed.mockRejectedValue(
        new BusinessException('A bot check is required', 'BOT_CHECK_REQUIRED', 428),
      );

      await expect(service.login('a@b', 'p')).rejects.toMatchObject({
        code: 'BOT_CHECK_REQUIRED',
      });
      expect(managerMock.login).not.toHaveBeenCalled();
      expect(loginScreening.recordFailure).not.toHaveBeenCalled();
    });

    it('counts a wrong password as a failed sign-in', async () => {
      managerMock.login.mockRejectedValue(new InvalidCredentialsException());

      await expect(service.login('a@b', 'wrong')).rejects.toBeInstanceOf(
        InvalidCredentialsException,
      );
      expect(loginScreening.recordFailure).toHaveBeenCalledWith('a@b', {
        ip: null,
        countryCode: null,
        userAgent: null,
      });
    });

    it('does not count a refusal that came after a correct password', async () => {
      managerMock.login.mockRejectedValue(
        new BusinessException('Email address is not verified', 'EMAIL_NOT_VERIFIED', 403),
      );

      await expect(service.login('a@b', 'right')).rejects.toBeInstanceOf(BusinessException);
      expect(loginScreening.recordFailure).not.toHaveBeenCalled();
    });

    it('records the device and clears failures on success, with the session origin', async () => {
      managerMock.login.mockResolvedValue({ tokens: {}, user: { id: 'u1', email: 'a@b' } });
      const screening = { device: { fingerprint: 'f'.repeat(64), deviceId: 'device-0001' } };
      const origin = {
        ipAddress: '198.51.100.7',
        countryCode: 'FR',
        userAgent: 'Mozilla/5.0',
        os: null,
        browser: null,
        deviceKind: null,
      };

      await service.login('a@b', 'p', { kind: SessionClientKind.WEB, origin }, screening);

      const screeningOrigin = { ip: '198.51.100.7', countryCode: 'FR', userAgent: 'Mozilla/5.0' };
      expect(loginScreening.assertAllowed).toHaveBeenCalledWith('a@b', screening, screeningOrigin);
      expect(loginScreening.recordSuccess).toHaveBeenCalledWith(
        'u1',
        'a@b',
        screening,
        screeningOrigin,
      );
    });
  });

  describe('refresh', () => {
    it('returns new tokens from manager', async () => {
      const result = { accessToken: 'new-a', refreshToken: 'new-r' };
      managerMock.refresh.mockResolvedValue(result);
      const out = await service.refresh('old-r');
      expect(out).toBe(result);
      expect(managerMock.refresh).toHaveBeenCalledWith('old-r');
    });

    // The VS Code extension refreshes silently on a schedule, so every refresh
    // is an opportunity to write a long-lived credential into a log sink.
    it('never writes the presented or issued refresh token to any log', async () => {
      const presented = 'presented-refresh-token-that-must-not-leak';
      const issued = 'issued-refresh-token-that-must-not-leak';
      managerMock.refresh.mockResolvedValue({
        tokens: { accessToken: 'new-a', refreshToken: issued },
      });
      const logged: unknown[] = [];
      const captureLog = (...parts: unknown[]): void => {
        logged.push(...parts);
      };
      vi.spyOn(Logger.prototype, 'log').mockImplementation(captureLog);
      vi.spyOn(Logger.prototype, 'debug').mockImplementation(captureLog);
      vi.spyOn(Logger.prototype, 'warn').mockImplementation(captureLog);

      await service.refresh(presented);

      const published = JSON.stringify([...logged, ...rabbitMock.publish.mock.calls]);
      expect(published).not.toContain(presented);
      expect(published).not.toContain(issued);
    });

    it('surfaces a rejected refresh token without echoing it', async () => {
      const presented = 'revoked-refresh-token-that-must-not-leak';
      managerMock.refresh.mockRejectedValue(new InvalidRefreshTokenException());

      const failure = await service.refresh(presented).catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(InvalidRefreshTokenException);
      expect(String(failure)).not.toContain(presented);
      expect(JSON.stringify((failure as InvalidRefreshTokenException).getResponse())).not.toContain(
        presented,
      );
    });
  });

  describe('logout', () => {
    it('delegates to manager and publishes USER_LOGOUT', async () => {
      await service.logout('u1', 'session-1');
      expect(managerMock.logout).toHaveBeenCalledWith('u1', 'session-1');
      expect(rabbitMock.publish).toHaveBeenCalledWith(
        EventPattern.USER_LOGOUT,
        expect.objectContaining({ userId: 'u1' }),
      );
    });
  });

  describe('web session (refresh cookie)', () => {
    it('refreshes and keeps whether the login was remembered', async () => {
      const tokens = { accessToken: 'a', refreshToken: 'r' };
      managerMock.isPersistentSession.mockResolvedValue(false);
      managerMock.refresh.mockResolvedValue({ tokens });

      await expect(service.refreshWebSession('old-r')).resolves.toEqual({
        tokens,
        persistent: false,
      });
    });

    it('refuses a request with no cookie without touching any session', async () => {
      await expect(service.refreshWebSession(null)).rejects.toBeInstanceOf(
        InvalidRefreshTokenException,
      );
      expect(managerMock.refresh).not.toHaveBeenCalled();
    });

    it('ends the login of the cookie and publishes USER_LOGOUT', async () => {
      managerMock.logoutByRefreshToken.mockResolvedValue({ userId: 'u1', clientKind: 'WEB' });

      await service.logoutWebSession('r');

      expect(rabbitMock.publish).toHaveBeenCalledWith(
        EventPattern.USER_LOGOUT,
        expect.objectContaining({ userId: 'u1' }),
      );
    });

    it('publishes nothing for a cookie that names no open login', async () => {
      managerMock.logoutByRefreshToken.mockResolvedValue(null);

      await service.logoutWebSession('unknown');

      expect(rabbitMock.publish).not.toHaveBeenCalled();
    });
  });

  describe('getProfile', () => {
    it('returns profile from manager', async () => {
      const profile = { id: 'u1', email: 'a@b' };
      managerMock.getProfile.mockResolvedValue(profile);
      const out = await service.getProfile('u1');
      expect(out).toBe(profile);
    });
  });
});
