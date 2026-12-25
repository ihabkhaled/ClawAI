// Live & Videos behind the feature-access rule (design 19, owner answers 2026-11-30). The real
// access service, entitlements cache, sessions service and capture service run; the account service,
// the database and the run machinery are faked.

import { HttpStatus } from '@nestjs/common';
import { FeatureAccessState, Permission } from '@claw/shared-types';

import {
  LiveCapability,
  LiveMode,
  LiveSessionState,
  LiveSourceKind,
} from '../../../../generated/prisma';
import { LIVE_ACCESS_GRACE_MS } from '../../../access/constants/live-access.constants';
import { LiveEntitlementsManager } from '../../../access/managers/live-entitlements.manager';
import { LiveAccessService } from '../../../access/services/live-access.service';
import { pcmToWav } from '../../../processing/utilities/wav.utility';
import { LiveCaptureService } from '../live-capture.service';
import { LiveSessionsService } from '../live-sessions.service';

const LIMITS = { freeSecondsPerMonth: 1800, paidMicroUsdPerMinute: 20_000 };

const resolution = {
  sourceKind: LiveSourceKind.HLS,
  capability: LiveCapability.AUDIO_VISION,
  sourceIdentity: 'id',
  accessScope: 'PUBLIC',
  normalizedUrl: 'https://x/live.m3u8',
  declaredHost: 'x',
  embedUrl: null,
  reasonCode: null,
  platform: null,
  chatEmbedUrl: null,
  watchUrl: '',
  embedNeedsParent: false,
  chatNeedsEmbedDomain: false,
  durationSeconds: null,
  portrait: false,
};

const open = {
  id: 'sess1',
  userId: 'u1',
  streamId: 'stream1',
  runId: 'run1',
  state: LiveSessionState.ACTIVE,
  mode: LiveMode.AUDIO,
  language: 'en',
  summary: false,
};

const createBody = {
  url: 'https://x/live.m3u8',
  language: 'en',
  mode: LiveMode.AUDIO,
  attestRights: true,
  summarize: false,
};

function entitlementsOf(
  state: FeatureAccessState | undefined,
  permissions = [Permission.LIVE_USE],
) {
  return {
    isAdmin: false,
    permissions,
    plan: { slug: 'pro' },
    featureAccess: state === undefined ? undefined : { LIVE_VIDEOS: state },
  };
}

function setup(config: Record<string, unknown> = {}) {
  const adapter = {
    getEntitlements: vi.fn().mockResolvedValue(entitlementsOf(FeatureAccessState.ENABLED)),
  };
  const policy = {
    version: 4,
    config: {
      featureEnabled: true,
      killSwitch: false,
      plans: { pro: { ...LIMITS, recordedVideoMaxSeconds: 600, maxConcurrentSessions: 2 } },
      defaultPlan: LIMITS,
      recordedVideoMaxSeconds: 10_800,
      maxSessionsPerUser: 3,
      ...config,
    },
  };
  const policies = {
    active: vi.fn().mockResolvedValue(policy),
    planPolicy: vi.fn((_policy: unknown, slug: string | null) =>
      slug === 'pro' ? policy.config.plans.pro : policy.config.defaultPlan,
    ),
  };
  const entitlements = new LiveEntitlementsManager(adapter as never);
  const access = new LiveAccessService(entitlements, policies as never);
  const deps = {
    sources: {
      resolve: vi.fn().mockResolvedValue(resolution),
      upsertStream: vi.fn().mockResolvedValue({ id: 'stream1', ...resolution }),
    },
    coordinator: { attach: vi.fn().mockResolvedValue({ runId: 'run1' }) },
    sessions: {
      create: vi.fn(),
      isStillWatching: vi.fn().mockResolvedValue(false),
      createWithinLimit: vi.fn(async (data: object) => ({ ...open, ...data })),
      findOwned: vi.fn().mockResolvedValue(open),
      approve: vi.fn(),
      updateLanguage: vi.fn(),
      switchRun: vi.fn(),
      findStreamCapability: vi.fn().mockResolvedValue(LiveCapability.AUDIO_VISION),
    },
    admission: {
      assertProcessingAllowed: vi.fn(),
      assertAttestation: vi.fn(),
      assertLimits: vi.fn(),
      assertCapacity: vi.fn(),
      assertMayStart: vi.fn(),
      limitReached: vi.fn(() => new Error('LIVE_SESSION_LIMIT')),
    },
    heartbeats: {
      beat: vi.fn(async (session: { state: LiveSessionState }) => ({ state: session.state })),
    },
    presence: { touch: vi.fn(), remove: vi.fn() },
    detacher: {
      detach: vi.fn().mockResolvedValue(true),
      settleRemainder: vi.fn(),
      leaveRun: vi.fn(),
    },
    closeTokens: { issue: vi.fn().mockReturnValue('tok'), verify: vi.fn() },
    presenter: { usage: vi.fn().mockResolvedValue({}) },
    billing: { usage: vi.fn().mockResolvedValue({ freeSecondsUsed: 0, freeSecondsTotal: 1800 }) },
  };
  const service = new LiveSessionsService(
    policies as never,
    deps.sources as never,
    deps.coordinator as never,
    deps.sessions as never,
    deps.admission as never,
    deps.heartbeats as never,
    deps.presence as never,
    deps.detacher as never,
    deps.closeTokens as never,
    deps.presenter as never,
    deps.billing as never,
    access,
  );
  return { service, access, adapter, policy, ...deps };
}

type World = ReturnType<typeof setup>;

const beat = { state: 'PLAYING', playbackAt: 1, atLiveEdge: true } as never;

const NEW_WORK: Array<[string, (world: World) => Promise<unknown>]> = [
  ['resolve', (world) => world.service.resolve(createBody.url, 'u1')],
  ['create', (world) => world.service.create('u1', createBody)],
  ['approve-credits', (world) => world.service.approveCredits('sess1', 'u1', {})],
  ['language change', (world) => world.service.update('sess1', 'u1', { language: 'fr' })],
  ['mode change', (world) => world.service.update('sess1', 'u1', { mode: LiveMode.AUDIO_VISION })],
];

function assertNothingStarted(world: World): void {
  expect(world.sources.resolve).not.toHaveBeenCalled();
  expect(world.coordinator.attach).not.toHaveBeenCalled();
  expect(world.sessions.create).not.toHaveBeenCalled();
  expect(world.sessions.createWithinLimit).not.toHaveBeenCalled();
  expect(world.sessions.approve).not.toHaveBeenCalled();
  expect(world.sessions.updateLanguage).not.toHaveBeenCalled();
  expect(world.sessions.switchRun).not.toHaveBeenCalled();
}

describe('Live new work', () => {
  it.each(NEW_WORK)('%s is refused without the role permission', async (_name, run) => {
    const world = setup();
    world.adapter.getEntitlements.mockResolvedValue(entitlementsOf(FeatureAccessState.ENABLED, []));

    await expect(run(world)).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
      response: { errorCode: 'FEATURE_NOT_PERMITTED', reason: 'ROLE' },
    });
    assertNothingStarted(world);
  });

  it.each(NEW_WORK)('%s is refused when the plan locks Live', async (_name, run) => {
    const world = setup();
    world.adapter.getEntitlements.mockResolvedValue(entitlementsOf(FeatureAccessState.LOCKED));

    await expect(run(world)).rejects.toMatchObject({
      status: HttpStatus.FORBIDDEN,
      response: { errorCode: 'FEATURE_NOT_IN_PLAN', reason: 'PLAN_LOCKED' },
    });
    assertNothingStarted(world);
  });

  it.each(NEW_WORK)(
    '%s answers 503 when the account service is down, even right after a good answer',
    async (_name, run) => {
      const world = setup();
      await world.access.requireRunning('u1');
      world.adapter.getEntitlements.mockRejectedValue(new Error('auth down'));

      await expect(run(world)).rejects.toMatchObject({
        status: HttpStatus.SERVICE_UNAVAILABLE,
        response: { errorCode: 'FEATURE_ACCESS_UNAVAILABLE' },
      });
      assertNothingStarted(world);
    },
  );

  it.each(NEW_WORK)('%s is closed to administrators too when Live is off', async (_name, run) => {
    const world = setup({ featureEnabled: false });
    world.adapter.getEntitlements.mockResolvedValue({
      ...entitlementsOf(undefined, []),
      isAdmin: true,
    });

    await expect(run(world)).rejects.toMatchObject({
      response: { errorCode: 'FEATURE_PLATFORM_CLOSED' },
    });
    assertNothingStarted(world);
  });

  it('lets an administrator work whatever the plan says', async () => {
    const world = setup();
    world.adapter.getEntitlements.mockResolvedValue({
      ...entitlementsOf(undefined, []),
      isAdmin: true,
    });

    await expect(world.service.create('u1', createBody)).resolves.toMatchObject({
      sessionId: 'sess1',
    });
  });

  it('resolves and creates under the plan’s recorded length', async () => {
    const world = setup();
    await world.service.resolve(createBody.url, 'u1');
    expect(world.sources.resolve).toHaveBeenLastCalledWith(createBody.url, 'u1', {
      maxSeconds: 600,
      cappedByPlan: true,
    });
    await world.service.create('u1', createBody);
    expect(world.sources.resolve).toHaveBeenLastCalledWith(createBody.url, 'u1', {
      maxSeconds: 600,
      cappedByPlan: true,
    });
  });

  it('checks the plan’s concurrent sessions again in the write, and leaves the run if it lost', async () => {
    const world = setup();
    world.sessions.createWithinLimit.mockResolvedValue(null as never);

    await expect(world.service.create('u1', createBody)).rejects.toThrow('LIVE_SESSION_LIMIT');

    expect(world.admission.assertLimits).toHaveBeenCalledWith('u1', expect.anything(), 2);
    expect(world.sessions.createWithinLimit).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'u1' }),
      2,
    );
    expect(world.detacher.leaveRun).toHaveBeenCalledWith('run1');
    expect(world.presence.touch).not.toHaveBeenCalled();
  });
});

describe('a running Live session', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('beats normally while the caller may use Live', async () => {
    const world = setup();
    await expect(world.service.heartbeat('sess1', 'u1', beat)).resolves.toEqual({
      state: LiveSessionState.ACTIVE,
    });
    expect(world.detacher.detach).not.toHaveBeenCalled();
  });

  it('is settled and detached at the next heartbeat once access is gone', async () => {
    const world = setup();
    world.adapter.getEntitlements.mockResolvedValue(entitlementsOf(FeatureAccessState.HIDDEN));
    world.sessions.findOwned
      .mockResolvedValueOnce(open)
      .mockResolvedValue({ ...open, state: LiveSessionState.DETACHED });

    await expect(world.service.heartbeat('sess1', 'u1', beat)).resolves.toEqual({
      state: LiveSessionState.DETACHED,
      accessReason: 'PLAN_HIDDEN',
    });
    expect(world.detacher.detach).toHaveBeenCalledWith(open, 'ACCESS_REVOKED');
  });

  it('keeps the last good answer for five minutes of an outage, then stops accruing', async () => {
    vi.useFakeTimers();
    const world = setup();
    await world.service.heartbeat('sess1', 'u1', beat);
    world.adapter.getEntitlements.mockRejectedValue(new Error('auth down'));

    vi.advanceTimersByTime(LIVE_ACCESS_GRACE_MS - 1000);
    await world.service.heartbeat('sess1', 'u1', beat);
    expect(world.heartbeats.beat).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(2000);
    await expect(world.service.heartbeat('sess1', 'u1', beat)).rejects.toMatchObject({
      status: HttpStatus.SERVICE_UNAVAILABLE,
    });
    expect(world.heartbeats.beat).toHaveBeenCalledTimes(2);
    expect(world.detacher.detach).not.toHaveBeenCalled();
  });

  it.each([
    ['denied', () => Promise.resolve(entitlementsOf(FeatureAccessState.HIDDEN, []))],
    ['unreachable', () => Promise.reject(new Error('auth down'))],
  ])('can always be closed when the account service says %s', async (_name, answer) => {
    const world = setup({ featureEnabled: false });
    world.adapter.getEntitlements.mockImplementation(answer);
    world.closeTokens.verify.mockReturnValue({ sessionId: 'sess1', userId: 'u1', expiresAt: 1 });

    await expect(world.service.close('sess1', 'u1')).resolves.toMatchObject({ sessionId: 'sess1' });
    await expect(
      world.service.closeWithToken('sess1', { body: { token: 'ok' } } as never),
    ).resolves.toEqual({ closed: true });
    expect(world.adapter.getEntitlements).not.toHaveBeenCalled();
  });

  it('keeps a foreign session a 404 before anything about access is asked', async () => {
    const world = setup();
    world.sessions.findOwned.mockResolvedValue(null);
    await expect(world.service.heartbeat('other', 'u1', beat)).rejects.toMatchObject({
      status: HttpStatus.NOT_FOUND,
    });
    await expect(world.service.approveCredits('other', 'u1', {})).rejects.toMatchObject({
      status: HttpStatus.NOT_FOUND,
    });
    expect(world.adapter.getEntitlements).not.toHaveBeenCalled();
  });
});

describe('browser-capture audio', () => {
  const target = {
    sessionId: 'sess1',
    state: LiveSessionState.ACTIVE,
    capability: LiveCapability.BROWSER_CAPTURE,
    runId: 'run1',
    captureSessionId: 'sess1',
    lastHeartbeatAt: new Date(),
    startedAt: new Date(),
  };

  it.each([
    ['revoked', () => Promise.resolve(entitlementsOf(FeatureAccessState.LOCKED)), 403],
    ['unreachable', () => Promise.reject(new Error('auth down')), 503],
  ])('accepts nothing when access is %s', async (_name, answer, status) => {
    const world = setup();
    world.adapter.getEntitlements.mockImplementation(answer);
    const capture = { claimRateSlot: vi.fn().mockResolvedValue(true), enqueue: vi.fn() };
    const guard = { assertWav: vi.fn().mockResolvedValue(undefined) };
    const service = new LiveCaptureService(
      {
        findTarget: vi.fn().mockResolvedValue({ ...target, lastHeartbeatAt: new Date() }),
      } as never,
      capture as never,
      world.access,
      guard as never,
    );

    await expect(
      service.ingest('sess1', 'u1', pcmToWav(Buffer.alloc(32_000), 16_000, 1), String(Date.now())),
    ).rejects.toMatchObject({ status });
    expect(capture.enqueue).not.toHaveBeenCalled();
    // Access is checked before the scan: a caller who may not use Live never costs one.
    expect(guard.assertWav).not.toHaveBeenCalled();
  });
});

describe('GET /live/config', () => {
  it('answers a denied caller too, with the reason', async () => {
    const world = setup();
    world.adapter.getEntitlements.mockResolvedValue(entitlementsOf(FeatureAccessState.LOCKED));
    await expect(world.access.config('u1')).resolves.toEqual({
      featureAvailable: true,
      accessAllowed: false,
      reason: 'PLAN_LOCKED',
      limits: null,
    });
  });

  it('gives an allowed caller the plan’s limits', async () => {
    await expect(setup().access.config('u1')).resolves.toEqual({
      featureAvailable: true,
      accessAllowed: true,
      reason: null,
      limits: { recordedVideoMaxSeconds: 600, maxConcurrentSessions: 2 },
    });
  });

  it('says closed without asking about the caller', async () => {
    const world = setup({ featureEnabled: false });
    await expect(world.access.config('u1')).resolves.toMatchObject({
      featureAvailable: false,
      accessAllowed: false,
      reason: 'PLATFORM_CLOSED',
    });
    expect(world.adapter.getEntitlements).not.toHaveBeenCalled();
  });

  it('reports a paused platform as not available', async () => {
    await expect(setup({ killSwitch: true }).access.config('u1')).resolves.toMatchObject({
      featureAvailable: false,
      accessAllowed: true,
    });
  });

  it('is a 503, never "no", when access cannot be checked', async () => {
    const world = setup();
    world.adapter.getEntitlements.mockRejectedValue(new Error('auth down'));
    await expect(world.access.config('u1')).rejects.toMatchObject({
      status: HttpStatus.SERVICE_UNAVAILABLE,
    });
  });
});

describe('the plan money limit of a new Live session', () => {
  it('starts nothing when refused', async () => {
    const world = setup();
    world.admission.assertMayStart.mockRejectedValue(new Error('limit'));

    await expect(world.service.create('u1', createBody)).rejects.toThrow('limit');
    expect(world.coordinator.attach).not.toHaveBeenCalled();
    expect(world.sessions.createWithinLimit).not.toHaveBeenCalled();
  });

  it('asks once on create, and never for a running session', async () => {
    const world = setup();
    await world.service.create('u1', createBody);
    await world.service.heartbeat('sess1', 'u1', beat);
    await world.service.approveCredits('sess1', 'u1', {});
    await world.service.update('sess1', 'u1', { mode: LiveMode.AUDIO_VISION });

    expect(world.admission.assertMayStart.mock.calls).toEqual([['u1']]);
  });
});
