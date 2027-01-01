import { Logger } from '@nestjs/common';

import { RetentionScheduler } from '../managers/retention-scheduler.manager';
import { RetentionRepository } from '../repositories/retention.repository';
import { RetentionService } from '../services/retention.service';
import { prismaDouble } from '../../../infrastructure/database/prisma/__tests__/support/prisma-double.helper';

const NOW = new Date('2026-12-10T12:00:00.000Z');
const DAY = 86_400_000;

function build(retentionDays = 90) {
  const repository = {
    deleteInvocationsBefore: vi.fn().mockResolvedValue(0),
    deleteConsentRequestsBefore: vi.fn().mockResolvedValue(0),
    deleteConnectRequestsBefore: vi.fn().mockResolvedValue(0),
    deleteExpiredOAuthStates: vi.fn().mockResolvedValue(0),
  };
  const settings = { loadRetentionDays: vi.fn().mockResolvedValue(retentionDays) };
  return {
    service: new RetentionService(repository as never, settings as never),
    repository,
    settings,
  };
}

describe('RetentionService', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('cuts invocations and consent requests at the admin retention setting', async () => {
    const { service, repository } = build(30);

    await service.sweep(NOW);

    const cutoff = new Date(NOW.getTime() - 30 * DAY);
    expect(repository.deleteInvocationsBefore).toHaveBeenCalledWith(cutoff, 1000);
    expect(repository.deleteConsentRequestsBefore).toHaveBeenCalledWith(cutoff, 1000);
    expect(repository.deleteExpiredOAuthStates).toHaveBeenCalledWith(NOW);
  });

  it('keeps going batch by batch and reports the totals', async () => {
    const { service, repository } = build();
    repository.deleteInvocationsBefore
      .mockResolvedValueOnce(1000)
      .mockResolvedValueOnce(1000)
      .mockResolvedValueOnce(7);
    repository.deleteExpiredOAuthStates.mockResolvedValue(3);

    await expect(service.sweep(NOW)).resolves.toEqual({
      invocations: 2007,
      consentRequests: 0,
      connectRequests: 0,
      oauthStates: 3,
    });
    expect(repository.deleteInvocationsBefore).toHaveBeenCalledTimes(3);
  });

  it('stops after a bounded number of batches; the next run takes the rest', async () => {
    const { service, repository } = build();
    repository.deleteInvocationsBefore.mockResolvedValue(1000);

    await service.sweep(NOW);

    expect(repository.deleteInvocationsBefore).toHaveBeenCalledTimes(100);
  });
});

describe('RetentionRepository', () => {
  function handlers() {
    const table = () => ({
      findMany: vi.fn().mockResolvedValue([{ id: 'a' }, { id: 'b' }]),
      deleteMany: vi.fn().mockResolvedValue({ count: 2 }),
    });
    return {
      pluginInvocation: table(),
      pluginConsentRequest: table(),
      pluginConnectRequest: table(),
      pluginOAuthState: table(),
    };
  }

  it('deletes one bounded batch of old invocation rows, re-checking the age', async () => {
    const prisma = handlers();
    const cutoff = new Date(NOW.getTime() - 90 * DAY);

    await expect(
      new RetentionRepository(prismaDouble(prisma)).deleteInvocationsBefore(cutoff, 500),
    ).resolves.toBe(2);

    expect(prisma.pluginInvocation.findMany).toHaveBeenCalledWith({
      where: { createdAt: { lt: cutoff } },
      select: { id: true },
      take: 500,
    });
    expect(prisma.pluginInvocation.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['a', 'b'] }, createdAt: { lt: cutoff } },
    });
  });

  it('only deletes consent requests whose deadline passed before the cutoff, never an open one', async () => {
    const prisma = handlers();
    const cutoff = new Date(NOW.getTime() - 90 * DAY);

    await new RetentionRepository(prismaDouble(prisma)).deleteConsentRequestsBefore(cutoff, 500);

    expect(prisma.pluginConsentRequest.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['a', 'b'] }, expiresAt: { lt: cutoff } },
    });
  });

  it('never deletes a standing "do not suggest again" connect row', async () => {
    const prisma = handlers();
    const cutoff = new Date(NOW.getTime() - 90 * DAY);

    await new RetentionRepository(prismaDouble(prisma)).deleteConnectRequestsBefore(cutoff, 500);

    expect(prisma.pluginConnectRequest.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['a', 'b'] }, expiresAt: { lt: cutoff }, neverSuggest: false },
    });
  });

  it('deletes nothing when nothing is old', async () => {
    const prisma = handlers();
    prisma.pluginInvocation.findMany.mockResolvedValue([]);

    await expect(
      new RetentionRepository(prismaDouble(prisma)).deleteInvocationsBefore(NOW, 500),
    ).resolves.toBe(0);
    expect(prisma.pluginInvocation.deleteMany).not.toHaveBeenCalled();
  });

  it('removes sign-in states that ran out', async () => {
    const prisma = handlers();

    await new RetentionRepository(prismaDouble(prisma)).deleteExpiredOAuthStates(NOW);

    expect(prisma.pluginOAuthState.deleteMany).toHaveBeenCalledWith({
      where: { expiresAt: { lt: NOW } },
    });
  });
});

describe('RetentionScheduler', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('runs a minute after boot, then every six hours, and stops on shutdown', async () => {
    const retention = { sweep: vi.fn().mockResolvedValue({}) };
    const scheduler = new RetentionScheduler(retention as never);

    scheduler.onModuleInit();
    expect(retention.sweep).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(retention.sweep).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(6 * 3_600_000);
    expect(retention.sweep).toHaveBeenCalledTimes(2);

    scheduler.onModuleDestroy();
    await vi.advanceTimersByTimeAsync(24 * 3_600_000);
    expect(retention.sweep).toHaveBeenCalledTimes(2);
  });

  it('survives a failing run and tries again next time', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const retention = { sweep: vi.fn().mockRejectedValue(new Error('db down')) };
    const scheduler = new RetentionScheduler(retention as never);

    scheduler.onModuleInit();
    await vi.advanceTimersByTimeAsync(60_000 + 6 * 3_600_000);

    expect(retention.sweep).toHaveBeenCalledTimes(2);
    expect(error).toHaveBeenCalled();
    scheduler.onModuleDestroy();
  });
});
