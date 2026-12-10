import type { Request, Response } from 'express';
import { type Mock, vi } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { AuthController } from '../auth.controller';
import { AuthService } from '../../services/auth.service';
import { PasswordResetService } from '../../services/password-reset.service';
import { UserRole } from '../../../../common/enums';
import { SessionClientKind } from '../../enums/session-client-kind.enum';
import { EmailVerificationService } from '../../services/email-verification.service';
import { EmailChangeService } from '../../services/email-change.service';
import { IS_PUBLIC_KEY } from '../../../../app/decorators/public.decorator';
import { AuthRateLimitService } from '../../services/auth-rate-limit.service';
import { AUTH_RATE_LIMIT_METADATA_KEY } from '../../constants/auth-rate-limit.constants';
import { AuthRateLimitPolicy } from '../../enums/auth-rate-limit-policy.enum';

const LOGIN_ORIGIN = {
  ipAddress: null,
  countryCode: null,
  userAgent: 'curl/8.4.0',
  os: null,
  browser: 'curl 8',
  deviceKind: 'TOOL',
};

function loginRequest(): Request {
  return {
    headers: { 'user-agent': 'curl/8.4.0' },
    socket: { remoteAddress: undefined },
  } as unknown as Request;
}

/** A client that is not a browser page gets both tokens in the body: nothing is set on the response. */
const NO_COOKIES = {} as Response;

describe('AuthController', () => {
  let controller: AuthController;
  let serviceMock: {
    register: Mock;
    login: Mock;
    refresh: Mock;
    logout: Mock;
    getProfile: Mock;
  };
  let passwordResetServiceMock: {
    requestReset: Mock;
    confirmReset: Mock;
  };
  let emailChangeServiceMock: { confirmEmailChange: Mock };

  beforeEach(async () => {
    serviceMock = {
      register: vi.fn(),
      login: vi.fn(),
      refresh: vi.fn(),
      logout: vi.fn(),
      getProfile: vi.fn(),
    };
    passwordResetServiceMock = {
      requestReset: vi.fn(),
      confirmReset: vi.fn(),
    };
    emailChangeServiceMock = { confirmEmailChange: vi.fn() };
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        { provide: AuthService, useValue: serviceMock },
        { provide: PasswordResetService, useValue: passwordResetServiceMock },
        { provide: EmailChangeService, useValue: emailChangeServiceMock },
        {
          provide: EmailVerificationService,
          useValue: { resend: vi.fn(), verify: vi.fn() },
        },
        { provide: AuthRateLimitService, useValue: { consume: vi.fn() } },
      ],
    }).compile();
    controller = module.get<AuthController>(AuthController);
  });

  it('register forwards the whole DTO', async () => {
    const dto = {
      email: 'new@example.com',
      password: 'SecurePass1!',
      firstName: 'Jane',
      lastName: 'Doe',
      phone: '+1234567890',
    };
    serviceMock.register.mockResolvedValue({ userId: 'u1', message: 'created' });

    await controller.register(dto, {
      headers: {},
      socket: { remoteAddress: undefined },
    } as unknown as Request);

    expect(serviceMock.register).toHaveBeenCalledWith(dto, {
      ip: null,
      countryCode: null,
      userAgent: null,
    });
  });

  it('login forwards email + password', async () => {
    const expected = {
      tokens: { accessToken: 'a', refreshToken: 'r' },
      user: { id: 'u1', email: 'a@b' },
    };
    serviceMock.login.mockResolvedValue(expected);
    const result = await controller.login(
      { email: 'a@b', password: 'p' },
      loginRequest(),
      NO_COOKIES,
    );
    expect(serviceMock.login).toHaveBeenCalledWith(
      'a@b',
      'p',
      {
        // A body that names no client is UNKNOWN, never the web app.
        kind: SessionClientKind.UNKNOWN,
        name: 'Unknown client',
        persistent: true,
        origin: LOGIN_ORIGIN,
      },
      { botCheck: undefined, device: undefined },
    );
    expect(result).toBe(expected);
  });

  it('forwards validated VS Code session provenance', async () => {
    serviceMock.login.mockResolvedValue({
      tokens: { accessToken: 'a', refreshToken: 'r' },
      user: { id: 'u1', email: 'a@b' },
    });

    await controller.login(
      {
        email: 'a@b',
        password: 'p',
        clientKind: SessionClientKind.VSCODE,
        clientName: 'ClawAI for VS Code',
      },
      loginRequest(),
      NO_COOKIES,
    );

    expect(serviceMock.login).toHaveBeenCalledWith(
      'a@b',
      'p',
      {
        kind: SessionClientKind.VSCODE,
        name: 'ClawAI for VS Code',
        persistent: true,
        origin: LOGIN_ORIGIN,
      },
      { botCheck: undefined, device: undefined },
    );
  });

  it('forwards the bot check and the device of a login body', async () => {
    serviceMock.login.mockResolvedValue({ tokens: {}, user: { id: 'u1' } });
    const botCheck = { pow: { token: 't.s', nonce: '42' } };
    const device = { fingerprint: 'a'.repeat(64), deviceId: 'device-id-0001' };

    await controller.login(
      { email: 'a@b', password: 'p', botCheck, device },
      loginRequest(),
      NO_COOKIES,
    );

    expect(serviceMock.login).toHaveBeenCalledWith('a@b', 'p', expect.any(Object), {
      botCheck,
      device,
    });
  });

  it('forwards the user agent of a sign-up as part of its origin', async () => {
    serviceMock.register.mockResolvedValue({});
    const dto = { email: 'n@example.com', password: 'Pass1word', firstName: 'A', lastName: 'B' };

    await controller.register(dto, loginRequest());

    expect(serviceMock.register).toHaveBeenCalledWith(dto, {
      ip: null,
      countryCode: null,
      userAgent: 'curl/8.4.0',
    });
  });

  it('refresh forwards token', async () => {
    const expected = { tokens: { accessToken: 'a', refreshToken: 'r' } };
    serviceMock.refresh.mockResolvedValue(expected);
    const result = await controller.refresh({ refreshToken: 'old' }, loginRequest());
    expect(serviceMock.refresh).toHaveBeenCalledWith('old');
    expect(result).toBe(expected);
  });

  it('logout forwards the authenticated user and session IDs', async () => {
    await controller.logout({
      id: 'u1',
      email: 'a',
      role: UserRole.OPERATOR,
      sessionId: 'session-1',
      clientSurface: 'CLI',
    } as never);
    expect(serviceMock.logout).toHaveBeenCalledWith('u1', 'session-1', 'CLI');
  });

  it('me returns profile from service', async () => {
    const profile = { id: 'u1', email: 'a@b' };
    serviceMock.getProfile.mockResolvedValue(profile);
    const result = await controller.me({ id: 'u1' } as never);
    expect(result).toBe(profile);
  });

  it('public email-change confirmation delegates the raw token', async () => {
    emailChangeServiceMock.confirmEmailChange.mockResolvedValue({ changed: true });

    await expect(controller.confirmEmailChange({ token: 'raw-token' })).resolves.toEqual({
      changed: true,
    });
    expect(emailChangeServiceMock.confirmEmailChange).toHaveBeenCalledWith('raw-token');
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, AuthController.prototype.confirmEmailChange)).toBe(
      true,
    );
  });

  it.each([
    ['register', AuthRateLimitPolicy.REGISTER],
    ['login', AuthRateLimitPolicy.LOGIN],
    ['refresh', AuthRateLimitPolicy.REFRESH],
    ['requestPasswordReset', AuthRateLimitPolicy.PASSWORD_RESET_REQUEST],
    ['confirmPasswordReset', AuthRateLimitPolicy.PASSWORD_RESET_CONFIRM],
    ['resendVerification', AuthRateLimitPolicy.EMAIL_VERIFICATION_RESEND],
    ['verifyEmail', AuthRateLimitPolicy.EMAIL_VERIFICATION_CONFIRM],
    ['confirmEmailChange', AuthRateLimitPolicy.EMAIL_CHANGE_CONFIRM],
  ] as const)('puts %s under the %s rate-limit policy', (method, policy) => {
    expect(Reflect.getMetadata(AUTH_RATE_LIMIT_METADATA_KEY, controller[method])).toBe(policy);
  });

  it('leaves authenticated routes outside the sign-in budgets', () => {
    expect(Reflect.getMetadata(AUTH_RATE_LIMIT_METADATA_KEY, controller.me)).toBeUndefined();
    expect(Reflect.getMetadata(AUTH_RATE_LIMIT_METADATA_KEY, controller.logout)).toBeUndefined();
  });
});
