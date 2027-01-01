import { IncomingMessage } from 'node:http';
import { Socket } from 'node:net';
import { Reflector } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import type * as SharedAuth from '@claw/shared-auth';
import { assertNoPendingPasswordChange, PasswordChangeRequiredException } from '@claw/shared-auth';
import { DeviceTokenClass } from '@claw/shared-types';

import { AgentKeyGuard } from '../agent-key.guard';
import { CompatAgentGuard } from '../compat-agent.guard';
import { DeviceAccessGuard } from '../device-access.guard';
import { RunnerTokenGuard } from '../runner-token.guard';
import { useAgentTestConfig } from '../../testing/agent-test-env';
import { issueRunnerToken } from '../../utilities/runner-token.utility';
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';
import { AgentSessionRepository } from '../../../modules/agent/repositories/agent-session.repository';
import { DeviceRepository } from '../../../modules/agent/repositories/device.repository';
import { RunnerCredentialRepository } from '../../../modules/agent/repositories/runner-credential.repository';
import { RevocationCacheService } from '../../../modules/agent/services/revocation-cache.service';
import { TokenService } from '../../../modules/agent/services/token.service';
import type { AgentRequest } from '../../types/auth.types';

vi.mock('@claw/shared-auth', async (importOriginal) => ({
  ...(await importOriginal<typeof SharedAuth>()),
  assertNoPendingPasswordChange: vi.fn(),
}));

// ADR-265: an agent credential carries no claim, so each guard that admits one asks by user.
function stub<T extends object>(
  type: abstract new (...args: never[]) => T,
  members: Partial<T>,
): T {
  return Object.assign(Object.create(type.prototype) as T, members);
}

function contextWith(authorization: string): ExecutionContextHost {
  const request: AgentRequest = Object.assign(new IncomingMessage(new Socket()), {});
  request.headers['authorization'] = authorization;
  return new ExecutionContextHost([request, {}], Object, () => {});
}

const legacyGuard = (): AgentKeyGuard =>
  new AgentKeyGuard(
    prismaDouble({
      agentSession: {
        findUnique: vi.fn().mockResolvedValue({ id: 's1', userId: 'user-1', status: 'CONNECTED' }),
      },
    }),
  );

const deviceGuard = (): DeviceAccessGuard =>
  new DeviceAccessGuard(
    new TokenService(),
    stub(DeviceRepository, {
      findById: vi.fn().mockResolvedValue({
        id: 'device-1',
        userId: 'user-1',
        orgId: null,
        status: 'ACTIVE',
        tokenClass: DeviceTokenClass.DEVICE,
        scopesCsv: '',
      }),
    }),
    stub(RevocationCacheService, {
      isJtiRevoked: vi.fn().mockResolvedValue(false),
      isDeviceRevoked: vi.fn().mockResolvedValue(false),
    }),
    new Reflector(),
  );

const deviceBearer = (): string =>
  `Bearer ${
    new TokenService().issuePair('user-1', 'device-1', [], null, DeviceTokenClass.DEVICE).pair
      .accessToken
  }`;

describe('agent credentials while a password change is pending', () => {
  beforeAll(() => {
    useAgentTestConfig();
  });

  beforeEach(() => {
    vi.mocked(assertNoPendingPasswordChange).mockRejectedValue(
      new PasswordChangeRequiredException(),
    );
  });

  it('refuses a device token', async () => {
    await expect(deviceGuard().canActivate(contextWith(deviceBearer()))).rejects.toBeInstanceOf(
      PasswordChangeRequiredException,
    );
    expect(assertNoPendingPasswordChange).toHaveBeenCalledWith('user-1');
  });

  it('refuses a legacy session key', async () => {
    await expect(legacyGuard().canActivate(contextWith('Bearer key'))).rejects.toBeInstanceOf(
      PasswordChangeRequiredException,
    );
  });

  it('refuses a runner token', async () => {
    const guard = new RunnerTokenGuard(
      stub(RunnerCredentialRepository, {
        findActiveByHash: vi.fn().mockResolvedValue({ sessionId: 'r1', userId: 'user-1' }),
      }),
    );

    await expect(
      guard.canActivate(contextWith(`Bearer ${issueRunnerToken().token}`)),
    ).rejects.toBeInstanceOf(PasswordChangeRequiredException);
  });

  // The compat guard turns every other failure into 401, which a client answers by pairing again.
  it('keeps the typed refusal through the compat guard, for both credential kinds', async () => {
    const compat = new CompatAgentGuard(
      deviceGuard(),
      legacyGuard(),
      stub(AgentSessionRepository, { findById: vi.fn() }),
    );

    await expect(compat.canActivate(contextWith(deviceBearer()))).rejects.toBeInstanceOf(
      PasswordChangeRequiredException,
    );
    await expect(compat.canActivate(contextWith('Bearer session-key'))).rejects.toBeInstanceOf(
      PasswordChangeRequiredException,
    );
  });

  it('admits them again once nothing is pending', async () => {
    vi.mocked(assertNoPendingPasswordChange).mockResolvedValue(undefined);

    await expect(legacyGuard().canActivate(contextWith('Bearer key'))).resolves.toBe(true);
    await expect(deviceGuard().canActivate(contextWith(deviceBearer()))).resolves.toBe(true);
  });
});
