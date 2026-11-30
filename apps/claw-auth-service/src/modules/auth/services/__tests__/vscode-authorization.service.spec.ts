import { vi } from 'vitest';
import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { EventPattern } from '@claw/shared-types';

import { RedisService } from '../../../../infrastructure/redis/redis.service';
import { UserRole, UserStatus } from '../../../../common/enums';
import { TokenSessionManager } from '../../managers/token-session.manager';
import { AuthRepository } from '../../repositories/auth.repository';
import { vscodeAuthorizationInitSchema } from '../../dto/vscode-authorization.dto';
import { createPkceChallenge } from '../../utilities/vscode-authorization.utility';
import { VscodeAuthorizationService } from '../vscode-authorization.service';

describe('VscodeAuthorizationService', () => {
  const values = new Map<string, string>();
  const redis = {
    set: vi.fn(async (key: string, value: string) => {
      values.set(key, value);
    }),
    get: vi.fn(async (key: string) => values.get(key) ?? null),
    getClient: vi.fn(() => ({
      getdel: vi.fn(async (key: string) => {
        const value = values.get(key) ?? null;
        values.delete(key);
        return value;
      }),
    })),
  };
  const repository = {
    findUserById: vi.fn(async () => ({
      id: 'user-1',
      email: 'user@example.com',
      username: 'user',
      passwordHash: 'redacted',
      role: UserRole.USER,
      status: UserStatus.ACTIVE,
      mustChangePassword: false,
      languagePreference: 'en',
      appearancePreference: 'SYSTEM',
      createdAt: new Date(),
      updatedAt: new Date(),
    })),
  };
  const tokens = {
    accessToken: 'access',
    refreshToken: 'refresh',
    expiresIn: 900,
    refreshExpiresIn: 2_592_000,
    tokenType: 'Bearer' as const,
  };
  const tokenSessionManager = {
    issue: vi.fn(async () => tokens),
  };
  const rabbit = { publish: vi.fn(async () => {}) };
  let service: VscodeAuthorizationService;

  beforeEach(async () => {
    values.clear();
    vi.clearAllMocks();
    const module = await Test.createTestingModule({
      providers: [
        VscodeAuthorizationService,
        { provide: RedisService, useValue: redis },
        { provide: AuthRepository, useValue: repository },
        { provide: TokenSessionManager, useValue: tokenSessionManager },
        { provide: RabbitMQService, useValue: rabbit },
      ],
    }).compile();
    service = module.get(VscodeAuthorizationService);
  });

  it('issues a one-time standard VS Code session after browser approval and PKCE exchange', async () => {
    const verifier = 'v'.repeat(48);
    const initialized = await service.initialize({
      callbackUri: 'vscode://clawai.clawai-coding-agent/auth/callback',
      clientName: 'ClawAI for VS Code',
      codeChallenge: createPkceChallenge(verifier),
      state: 's'.repeat(43),
    });

    await expect(service.details(initialized.requestId)).resolves.toEqual({
      clientName: 'ClawAI for VS Code',
      expiresIn: 600,
    });
    const approval = await service.approve(initialized.requestId, 'user-1');
    const code = new URL(approval.redirectUri).searchParams.get('code');

    // The account id rides with the tokens so the extension can tell the SAME
    // user authorizing in a second window from a different account taking over
    // the shared session slot. Without it, a second window logged the first out.
    await expect(service.exchange(code ?? '', verifier)).resolves.toEqual({
      tokens,
      accountId: 'user-1',
    });
    await expect(service.exchange(code ?? '', verifier)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(tokenSessionManager.issue).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'user-1' }),
      { kind: 'VSCODE', name: 'ClawAI for VS Code' },
    );
  });

  const authorize = async (clientKind?: 'VSCODE' | 'CLI'): Promise<void> => {
    const verifier = 'v'.repeat(48);
    const initialized = await service.initialize({
      callbackUri: 'vscode://clawai.clawai-coding-agent/auth/callback',
      clientName: 'ClawAI headless',
      codeChallenge: createPkceChallenge(verifier),
      state: 's'.repeat(43),
      ...(clientKind === undefined ? {} : { clientKind }),
    });
    const approval = await service.approve(initialized.requestId, 'user-1');
    const code = new URL(approval.redirectUri).searchParams.get('code') ?? '';
    await service.exchange(code, verifier, {
      ipAddress: '203.0.113.7',
      countryCode: null,
      userAgent: 'clawai-cli/1.0',
      os: null,
      browser: null,
      deviceKind: null,
    });
  };

  it('issues a CLI session when the command line asked for one', async () => {
    await authorize('CLI');

    expect(tokenSessionManager.issue).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'user-1' }),
      expect.objectContaining({ kind: 'CLI' }),
    );
  });

  it.each([
    ['CLI', 'CLI'],
    [undefined, 'VSCODE'],
  ] as const)('audits the %s sign-in as a %s login', async (asked, expected) => {
    await authorize(asked);

    expect(rabbit.publish).toHaveBeenCalledWith(
      EventPattern.USER_LOGIN,
      expect.objectContaining({
        userId: 'user-1',
        email: 'user@example.com',
        client: expected,
        ipAddress: '203.0.113.7',
        userAgent: 'clawai-cli/1.0',
      }),
    );
  });

  it('accepts CLI and VSCODE on init and nothing else', () => {
    const base = {
      callbackUri: 'vscode://clawai.clawai-coding-agent/auth/callback',
      clientName: 'ClawAI headless',
      codeChallenge: 'c'.repeat(43),
      state: 's'.repeat(43),
    };

    expect(vscodeAuthorizationInitSchema.safeParse({ ...base, clientKind: 'CLI' }).success).toBe(
      true,
    );
    expect(vscodeAuthorizationInitSchema.safeParse(base).success).toBe(true);
    expect(vscodeAuthorizationInitSchema.safeParse({ ...base, clientKind: 'WEB' }).success).toBe(
      false,
    );
  });

  it('rejects callbacks that cannot return to this extension', async () => {
    await expect(
      service.initialize({
        callbackUri: 'https://evil.example/callback',
        clientName: 'ClawAI for VS Code',
        codeChallenge: 'c'.repeat(43),
        state: 's'.repeat(43),
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('consumes a code when the verifier does not match', async () => {
    const initialized = await service.initialize({
      callbackUri: 'vscode://clawai.clawai-coding-agent/auth/callback',
      clientName: 'ClawAI for VS Code',
      codeChallenge: createPkceChallenge('v'.repeat(48)),
      state: 's'.repeat(43),
    });
    const approval = await service.approve(initialized.requestId, 'user-1');
    const code = new URL(approval.redirectUri).searchParams.get('code') ?? '';

    await expect(service.exchange(code, 'x'.repeat(48))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(service.exchange(code, 'v'.repeat(48))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});
