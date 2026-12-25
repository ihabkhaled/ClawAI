import { VideoProjectStatus } from '../../../../generated/prisma';
import { VideoProjectLifecycleService } from '../video-project-lifecycle.service';

const NOW = new Date('2026-12-24T12:00:00.000Z');
const SETTINGS = {
  projectsEnabled: true,
  perUserAtOnce: 1,
  queueLimit: 50,
  freePerMonth: 1,
  listPageSize: 20,
  captionChars: 60,
};

function projectRow(overrides: Record<string, unknown> = {}) {
  return {
    id: 'p1',
    userId: 'owner',
    status: VideoProjectStatus.DRAFT,
    payer: 'CREDIT',
    quotedMicroUsd: 100,
    quoteExpiresAt: new Date(NOW.getTime() + 60_000),
    confirmedAt: null,
    shots: [],
    spec: { storyboard: { shots: [] } },
    createdAt: NOW,
    ...overrides,
  };
}

function build(row: ReturnType<typeof projectRow> | null = projectRow(), settings = SETTINGS) {
  const store = {
    findByIdForUser: vi.fn(async (_id: string, userId: string) =>
      row?.userId === userId ? row : null,
    ),
    countActiveForUser: vi.fn(async () => 0),
    countQueued: vi.fn(async () => 0),
    countFreeSince: vi.fn(async () => 0),
    confirmStart: vi.fn(async () => 'started'),
    requestStop: vi.fn(async () => undefined),
    queuePositionOf: vi.fn(async () => 1),
  };
  const money = { account: vi.fn(async () => ({ isFreePlan: false, canBuy: true })) };
  const worker = { kick: vi.fn() };
  const planGate = {
    assertTrialLive: vi.fn(async () => undefined),
    assertCanGenerate: vi.fn(async (_userId: string) => undefined),
  };
  const service = new VideoProjectLifecycleService(
    store as never,
    { read: () => settings } as never,
    money as never,
    () => NOW,
    worker as never,
    planGate as never,
  );
  return { service, store, money, worker, planGate };
}

describe('VideoProjectLifecycleService', () => {
  it('answers 404 to a foreign user on every route, the same as a missing project', async () => {
    const { service, store } = build();
    for (const call of [
      () => service.get('stranger', 'p1'),
      () => service.start('stranger', 'p1'),
      () => service.stop('stranger', 'p1'),
      () => service.captions('stranger', 'p1'),
    ]) {
      await expect(call()).rejects.toMatchObject({ code: 'VIDEO_PROJECT_NOT_FOUND' });
    }
    expect(store.confirmStart).not.toHaveBeenCalled();
    expect(store.requestStop).not.toHaveBeenCalled();
  });

  it('refuses a new start while the admin switch is off', async () => {
    const { service, store } = build(projectRow(), { ...SETTINGS, projectsEnabled: false });
    await expect(service.start('owner', 'p1')).rejects.toMatchObject({
      code: 'VIDEO_PROJECTS_OFF',
    });
    expect(store.confirmStart).not.toHaveBeenCalled();
  });

  it('keeps every made video readable, listed and stoppable while the switch is off', async () => {
    const off = { ...SETTINGS, projectsEnabled: false };
    const { service, store } = build(projectRow({ status: 'COMPLETED' }), off);
    Object.assign(store, { listForUser: vi.fn(async () => [{ id: 'p1' }]) });
    await expect(service.get('owner', 'p1')).resolves.toMatchObject({ id: 'p1' });
    await expect(service.list('owner', 10, undefined)).resolves.toMatchObject({
      items: [{ id: 'p1' }],
    });
    await expect(service.captions('owner', 'p1')).resolves.toBeNull();
    await expect(service.stop('owner', 'p1')).resolves.toMatchObject({ id: 'p1' });
    // A second press of Start on a video that already ran is only a read.
    await expect(service.start('owner', 'p1')).resolves.toMatchObject({ id: 'p1' });
  });

  it('starts a draft once: one confirm and one wake-up', async () => {
    const { service, store, worker } = build();
    await service.start('owner', 'p1');
    expect(store.confirmStart).toHaveBeenCalledTimes(1);
    expect(worker.kick).toHaveBeenCalledTimes(1);
  });

  it('a second Start on an already started project changes nothing (double start makes one project)', async () => {
    const { service, store, worker } = build(projectRow({ status: VideoProjectStatus.QUEUED }));
    await service.start('owner', 'p1');
    await service.start('owner', 'p1');
    expect(store.confirmStart).not.toHaveBeenCalled();
    expect(worker.kick).not.toHaveBeenCalled();
  });

  it('refuses an expired quote with 409, so the user sees a fresh price first', async () => {
    const { service, store } = build(projectRow({ quoteExpiresAt: new Date(NOW.getTime() - 1) }));
    await expect(service.start('owner', 'p1')).rejects.toMatchObject({
      code: 'VIDEO_QUOTE_EXPIRED',
    });
    expect(store.confirmStart).not.toHaveBeenCalled();
  });

  it('refuses a second video at once and a full queue', async () => {
    const busy = build();
    busy.store.countActiveForUser.mockResolvedValueOnce(1);
    await expect(busy.service.start('owner', 'p1')).rejects.toMatchObject({ status: 409 });
    const full = build();
    full.store.countQueued.mockResolvedValueOnce(50);
    await expect(full.service.start('owner', 'p1')).rejects.toMatchObject({ status: 503 });
  });

  it('refuses a paid video when the account cannot buy (402), and when prices are down (503)', async () => {
    const poor = build();
    poor.money.account.mockResolvedValueOnce({ isFreePlan: false, canBuy: false });
    await expect(poor.service.start('owner', 'p1')).rejects.toMatchObject({ status: 402 });
    const down = build();
    down.money.account.mockRejectedValueOnce(new Error('down'));
    await expect(down.service.start('owner', 'p1')).rejects.toMatchObject({ status: 503 });
    expect(poor.store.confirmStart).not.toHaveBeenCalled();
  });

  it('refuses Start when the price is more than the wallet holds, and starts when it is not', async () => {
    const row = projectRow({ payer: 'CREDIT', quotedMicroUsd: 500_000 });
    const short = build(row);
    short.money.account.mockResolvedValueOnce({
      isFreePlan: false,
      canBuy: true,
      availableMicroUsd: 499_999,
    } as never);
    await expect(short.service.start('owner', 'p1')).rejects.toMatchObject({ status: 402 });
    expect(short.store.confirmStart).not.toHaveBeenCalled();
    const enough = build(row);
    enough.money.account.mockResolvedValueOnce({
      isFreePlan: false,
      canBuy: true,
      availableMicroUsd: 500_000,
    } as never);
    await enough.service.start('owner', 'p1');
    expect(enough.store.confirmStart).toHaveBeenCalledTimes(1);
  });

  it('refuses a second free video in the month', async () => {
    const free = build(projectRow({ payer: 'PLAN_FREE_COUNT' }));
    free.store.countFreeSince.mockResolvedValueOnce(1);
    await expect(free.service.start('owner', 'p1')).rejects.toMatchObject({ status: 403 });
    expect(free.money.account).not.toHaveBeenCalled();
  });

  it('asks a queued project to stop, and leaves a finished one alone', async () => {
    const running = build(projectRow({ status: VideoProjectStatus.RUNNING }));
    await running.service.stop('owner', 'p1');
    expect(running.store.requestStop).toHaveBeenCalledTimes(1);
    const done = build(projectRow({ status: VideoProjectStatus.COMPLETED }));
    await done.service.stop('owner', 'p1');
    expect(done.store.requestStop).not.toHaveBeenCalled();
  });

  it('checks the plan itself on Start, so a direct call cannot skip chat (paid payer)', async () => {
    const { service, planGate, store } = build();
    planGate.assertCanGenerate.mockRejectedValueOnce(
      Object.assign(new Error('Feature not available on your plan'), { status: 403 }),
    );
    await expect(service.start('owner', 'p1')).rejects.toMatchObject({ status: 403 });
    expect(store.confirmStart).not.toHaveBeenCalled();
    await service.start('owner', 'p1');
    expect(planGate.assertCanGenerate).toHaveBeenCalledWith('owner');
    expect(store.confirmStart).toHaveBeenCalledTimes(1);
  });

  it('lets the free monthly drawn video start on the plan allowance, with no media feature', async () => {
    const { service, planGate, store } = build(
      projectRow({ payer: 'PLAN_FREE_COUNT', kind: 'DRAWN' }),
    );
    await service.start('owner', 'p1');
    expect(planGate.assertCanGenerate).not.toHaveBeenCalled();
    expect(store.confirmStart).toHaveBeenCalledTimes(1);
  });

  it('never starts a filmed video that is marked as the free one', async () => {
    const { service, store } = build(projectRow({ payer: 'PLAN_FREE_COUNT', kind: 'FILMED' }));
    await expect(service.start('owner', 'p1')).rejects.toMatchObject({ status: 403 });
    expect(store.confirmStart).not.toHaveBeenCalled();
  });

  it('refuses a filmed draft once the plan can no longer film, with bought credit or without', async () => {
    for (const account of [
      { isFreePlan: false, canBuy: true, filmedBlocked: true },
      { isFreePlan: true, canBuy: false },
    ]) {
      const { service, money, planGate, store } = build(projectRow({ kind: 'FILMED' }));
      money.account.mockResolvedValueOnce(account);
      await expect(service.start('owner', 'p1')).rejects.toMatchObject({
        code: 'VIDEO_NOT_ON_PLAN',
        status: 403,
        message: 'A filmed video is not part of the free plan',
      });
      expect(planGate.assertCanGenerate).not.toHaveBeenCalled();
      expect(store.confirmStart).not.toHaveBeenCalled();
    }
  });

  it('starts no draft, free or paid, for an account whose trial is over', async () => {
    for (const payer of ['PLAN_FREE_COUNT', 'USER_CREDIT']) {
      const { service, planGate, store } = build(projectRow({ payer, kind: 'DRAWN' }));
      planGate.assertTrialLive.mockRejectedValueOnce(new Error('PLAN_TRIAL_EXPIRED'));
      await expect(service.start('owner', 'p1')).rejects.toThrow('PLAN_TRIAL_EXPIRED');
      expect(store.confirmStart).not.toHaveBeenCalled();
    }
  });

  it('starts a drawn draft of a Free account that bought credit', async () => {
    const { service, money, store } = build(projectRow({ kind: 'DRAWN' }));
    money.account.mockResolvedValueOnce({
      isFreePlan: false,
      canBuy: true,
      filmedBlocked: true,
    } as never);
    await service.start('owner', 'p1');
    expect(store.confirmStart).toHaveBeenCalledTimes(1);
  });
});

describe('VideoProjectLifecycleService, a Start that lost the race', () => {
  it.each([
    ['busy', 'VIDEO_ALREADY_RUNNING'],
    ['freeUsed', 'VIDEO_NOT_ON_PLAN'],
  ])('says why when the store answers %s', async (outcome, code) => {
    const { service, store, worker } = build();
    store.confirmStart.mockResolvedValue(outcome as never);

    await expect(service.start('owner', 'p1')).rejects.toMatchObject({ code });
    expect(worker.kick).not.toHaveBeenCalled();
  });
});
