import { beforeAll, describe, expect, it, vi } from 'vitest';
import { RabbitMQService } from '@claw/shared-rabbitmq';
import { EventPattern } from '@claw/shared-types';
import { useAgentTestConfig } from '../../../../common/testing/agent-test-env';
import { AccountStandingClient } from '../../clients/account-standing.client';
import { ACCOUNT_STANDING_BATCH_SIZE } from '../../constants/account-standing.constants';
import { AccountCredentialRepository } from '../../repositories/account-credential.repository';
import { DeviceRepository } from '../../repositories/device.repository';
import { RefreshTokenRepository } from '../../repositories/refresh-token.repository';
import { AccountStandingService } from '../account-standing.service';
import { RefreshService } from '../refresh.service';
import { RevocationCacheService } from '../revocation-cache.service';
import { TokenService } from '../token.service';
import type { Device, RefreshToken } from '../../../../generated/prisma';

function stub<T extends object>(
  type: abstract new (...args: never[]) => T,
  members: Partial<T>,
): T {
  return Object.assign(Object.create(type.prototype) as T, members);
}

const DAY_MS = 24 * 60 * 60 * 1_000;

function standing(blocked: string[] | null, liveUserIds: string[] = []) {
  const findBlocked = vi.fn((userIds: readonly string[]) =>
    Promise.resolve(blocked === null ? null : userIds.filter((id) => blocked.includes(id))),
  );
  const revokeAllForUser = vi.fn().mockResolvedValue({
    devices: [{ id: 'device-1', tokenClass: 'device' }],
    sessions: 1,
    runners: 1,
  });
  const publish = vi.fn().mockResolvedValue(undefined);
  const service = new AccountStandingService(
    stub(AccountStandingClient, { findBlocked }),
    stub(AccountCredentialRepository, {
      findUserIdsWithLiveCredentials: vi.fn().mockResolvedValue(liveUserIds),
      revokeAllForUser,
    }),
    stub(RabbitMQService, { publish }),
  );
  return { service, findBlocked, revokeAllForUser, publish };
}

function refreshWith(accounts: AccountStandingService, status: 'ACTIVE' | 'USED' = 'ACTIVE') {
  const create = vi.fn().mockResolvedValue({ id: 'rt-1' });
  const service = new RefreshService(
    stub(RefreshTokenRepository, {
      findByHash: vi.fn().mockResolvedValue({
        id: 'rt-0',
        deviceId: 'device-1',
        jti: 'jti-0',
        status,
        expiresAt: new Date(Date.now() + DAY_MS),
      } as RefreshToken),
      create,
      markUsed: vi.fn().mockResolvedValue(undefined),
    }),
    stub(DeviceRepository, {
      findById: vi.fn().mockResolvedValue({
        id: 'device-1',
        userId: 'user-1',
        orgId: null,
        scopesCsv: 'shell:exec',
        tokenClass: 'device',
        status: 'ACTIVE',
        createdAt: new Date(),
      } as Device),
      updateLastSeen: vi.fn().mockResolvedValue(undefined),
    }),
    new TokenService(),
    stub(RevocationCacheService, {}),
    stub(RabbitMQService, { publish: vi.fn().mockResolvedValue(undefined) }),
    accounts,
  );
  return { service, create };
}

describe('device refresh asks for the account standing (ADR-269)', () => {
  beforeAll(() => useAgentTestConfig());

  it('refuses a blocked account and revokes everything it holds', async () => {
    const accounts = standing(['user-1']);
    const { service, create } = refreshWith(accounts.service);

    await expect(service.refresh('presented', null)).rejects.toMatchObject({
      status: 401,
      code: 'device_revoked',
    });
    expect(accounts.revokeAllForUser).toHaveBeenCalledWith('user-1');
    expect(create).not.toHaveBeenCalled();
    expect(accounts.publish).toHaveBeenCalledWith(
      EventPattern.AGENT_DEVICE_REVOKED,
      expect.objectContaining({ deviceId: 'device-1', reason: 'account_blocked' }),
    );
  });

  it('issues nothing and revokes nothing when auth-service cannot answer', async () => {
    const accounts = standing(null);
    const { service, create } = refreshWith(accounts.service);

    // 503, not 401: the device keeps its credential and tries again.
    await expect(service.refresh('presented', null)).rejects.toMatchObject({ status: 503 });
    expect(create).not.toHaveBeenCalled();
    expect(accounts.revokeAllForUser).not.toHaveBeenCalled();
  });

  it('rotates as before for an account in good standing', async () => {
    const accounts = standing([]);
    const { service, create } = refreshWith(accounts.service);

    await expect(service.refresh('presented', null)).resolves.toHaveProperty('accessToken');
    expect(create).toHaveBeenCalledOnce();
  });
});

describe('the standing sweep covers session keys and runners, which never refresh', () => {
  beforeAll(() => useAgentTestConfig());

  it('revokes only the blocked accounts', async () => {
    const accounts = standing(['gone'], ['fine', 'gone']);

    await expect(accounts.service.sweep()).resolves.toBe(1);
    expect(accounts.revokeAllForUser).toHaveBeenCalledOnce();
    expect(accounts.revokeAllForUser).toHaveBeenCalledWith('gone');
  });

  it('asks in batches and revokes nothing when the answer is unknown', async () => {
    const ids = Array.from({ length: ACCOUNT_STANDING_BATCH_SIZE + 1 }, (_, i) => `u${String(i)}`);
    const accounts = standing(null, ids);

    await expect(accounts.service.sweep()).resolves.toBe(0);
    expect(accounts.findBlocked).toHaveBeenCalledTimes(1);
    expect(accounts.revokeAllForUser).not.toHaveBeenCalled();
  });

  it('goes on to the next account when one revocation fails', async () => {
    const accounts = standing(['a', 'b'], ['a', 'b']);
    accounts.revokeAllForUser.mockRejectedValueOnce(new Error('db down'));

    await expect(accounts.service.sweep()).resolves.toBe(1);
    expect(accounts.revokeAllForUser).toHaveBeenCalledTimes(2);
  });
});
