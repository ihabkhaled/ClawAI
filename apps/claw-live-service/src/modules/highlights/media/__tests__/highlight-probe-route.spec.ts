// `POST /highlights/sources/probe` over HTTP: the real controller, gate, filter and probe service.
// Only yt-dlp's answer, the policy and the entitlements are fakes.

import { type CanActivate, type ExecutionContext, type INestApplication } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ENTITLEMENTS_ADAPTER } from '@claw/shared-entitlements';
import { HighlightErrorCode, Permission } from '@claw/shared-types';

import { LIVE_REDIS_CLIENT } from '../../../../infrastructure/redis/constants/redis.constants';
import { ShareLinkService } from '../../../sources/services/share-link.service';
import {
  HIGHLIGHT_POLICY_PORT,
  HIGHLIGHT_PUBLICATION_PORT,
} from '../../contracts/constants/highlight-tokens.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import { HighlightSourceProbeController } from '../controllers/highlight-source-probe.controller';
import { HighlightProbeRunnerManager } from '../managers/highlight-probe-runner.manager';
import { HighlightProbeQuotaRepository } from '../repositories/highlight-probe-quota.repository';
import { HighlightProbeRouteService } from '../services/highlight-probe-route.service';
import { HighlightAccessService } from '../../shared/services/highlight-access.service';
import { HighlightSourceProbeService } from '../services/highlight-source-probe.service';

const { secret } = vi.hoisted(() => ({ secret: { available: true } }));

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: {
    // As AppConfig does on highlight-worker, which holds no secret.
    jwtSecret: () => {
      if (!secret.available) throw new Error('JWT_SECRET is not set in this LIVE_ROLE');
      return 'j'.repeat(40);
    },
  },
}));

class HeaderUserGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{
      headers: Record<string, string>;
      user?: { id: string };
    }>();
    request.user = { id: request.headers['x-test-user'] ?? 'alice' };
    return true;
  }
}

const YOUTUBE = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';
const config = {
  featureEnabled: true,
  killSwitch: false,
  deniedPlatforms: [] as string[],
};
const policy = {
  active: vi.fn(() => Promise.resolve({ version: 1, config })),
  planPolicy: vi.fn((_config: unknown, slug: string | null) => ({
    enabled: slug === 'pro',
    maxSourceSeconds: slug === 'pro' ? 7200 : 900,
  })),
};
const entitlements = {
  getEntitlements: vi.fn((userId: string) =>
    Promise.resolve({
      isAdmin: false,
      permissions: userId === 'nobody' ? [] : [Permission.HIGHLIGHTS_USE],
      plan: { slug: userId === 'alice' ? 'pro' : 'free' },
      featureAccess: { HIGHLIGHTS: userId === 'locked' ? 'LOCKED' : 'ENABLED' },
    }),
  ),
};
const runner = { read: vi.fn() };
const publications = { availability: vi.fn(() => Promise.resolve('AVAILABLE')) };
/** The two commands the daily counter sends, in one transaction. */
const counters = new Map<string, number>();
const ttls = new Map<string, number>();
const redisState = { isDown: false };
const redis = {
  multi: () => {
    const queued: (() => unknown)[] = [];
    const chain = {
      incr: (key: string) => {
        queued.push(() => {
          counters.set(key, (counters.get(key) ?? 0) + 1);
          return counters.get(key);
        });
        return chain;
      },
      expire: (key: string, seconds: number) => {
        queued.push(() => {
          ttls.set(key, seconds);
          return 1;
        });
        return chain;
      },
      exec: () =>
        redisState.isDown
          ? Promise.reject(new Error('redis is down'))
          : Promise.resolve(queued.map((run) => [null, run()])),
    };
    return chain;
  },
};
const facts = {
  durationMs: 19_000,
  title: 'Me at the zoo',
  width: 320,
  height: 240,
  reportedBytes: 1_000_000,
};

let app: INestApplication;
let base = '';
let probes: HighlightSourceProbeService;

beforeAll(async () => {
  const testing = await Test.createTestingModule({
    controllers: [HighlightSourceProbeController],
    providers: [
      HighlightSourceProbeService,
      HighlightProbeRouteService,
      HighlightProbeQuotaRepository,
      HighlightAccessService,
      { provide: LIVE_REDIS_CLIENT, useValue: redis },
      { provide: HighlightProbeRunnerManager, useValue: runner },
      { provide: ShareLinkService, useValue: { follow: (value: unknown) => value } },
      { provide: HIGHLIGHT_POLICY_PORT, useValue: policy },
      { provide: HIGHLIGHT_PUBLICATION_PORT, useValue: publications },
      { provide: ENTITLEMENTS_ADAPTER, useValue: entitlements },
      { provide: APP_GUARD, useClass: HeaderUserGuard },
    ],
  }).compile();
  app = testing.createNestApplication({ logger: false });
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  probes = testing.get(HighlightSourceProbeService);
});

afterAll(async () => {
  await app.close();
});

beforeEach(() => {
  Object.assign(config, { featureEnabled: true, killSwitch: false, deniedPlatforms: [] });
  runner.read.mockReset();
  runner.read.mockResolvedValue(facts);
  publications.availability.mockClear();
  counters.clear();
  ttls.clear();
  redisState.isDown = false;
});

async function call(body: unknown, user = 'alice') {
  const response = await fetch(`${base}/highlights/sources/probe`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-test-user': user },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

describe('POST /highlights/sources/probe', () => {
  it('answers with the canonical URL and a token bound to the caller', async () => {
    const answer = await call({ url: 'https://youtu.be/jNQXAC9IVRw' });
    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({
      platform: 'YOUTUBE',
      watchUrl: YOUTUBE,
      durationMs: 19_000,
      youtubeUpload: 'AVAILABLE',
    });
    // ADR-260: a YouTube link is asked like any other source, with the own-channel rule (the owner
    // of the video is proven when the job finishes), so a connected channel offers auto-upload.
    expect(publications.availability).toHaveBeenCalledWith({
      userId: 'alice',
      sourcePlatform: 'YOUTUBE',
      ownJob: true,
    });
    expect(runner.read).toHaveBeenCalledWith(YOUTUBE, 7200, undefined);
    const token = String(answer.body['probeToken']);
    expect(token.length).toBeLessThanOrEqual(8192);
    expect(probes.readProbeToken(token, 'alice')).toMatchObject({ watchUrl: YOUTUBE });
    expect(probes.readProbeToken(token, 'bob')).toBeNull();
    const expiry = Date.parse(String(answer.body['expiresAt'])) - Date.now();
    expect(expiry).toBeGreaterThan(590_000);
    expect(expiry).toBeLessThanOrEqual(600_000);
  });

  it('uses the caller plan length, also for a plan that cannot create jobs', async () => {
    expect((await call({ url: YOUTUBE }, 'bob')).status).toBe(200);
    expect(runner.read).toHaveBeenCalledWith(YOUTUBE, 900, undefined);
  });

  it('asks the publishing package about other platforms, without the own-channel rule', async () => {
    const answer = await call({ url: 'https://vimeo.com/76979871' });
    expect(answer.body['youtubeUpload']).toBe('AVAILABLE');
    expect(publications.availability).toHaveBeenCalledWith({
      userId: 'alice',
      sourcePlatform: 'VIMEO',
    });
  });

  it('keeps SOURCE_IS_YOUTUBE for a YouTube link when the package says the user has no channel', async () => {
    publications.availability.mockResolvedValueOnce('SOURCE_IS_YOUTUBE');
    const answer = await call({ url: YOUTUBE });
    expect(answer.body['youtubeUpload']).toBe('SOURCE_IS_YOUTUBE');
  });

  it('keeps SOURCE_IS_YOUTUBE for a YouTube link when the package fails: no checkbox on a guess', async () => {
    publications.availability.mockRejectedValueOnce(new Error('down'));
    const answer = await call({ url: YOUTUBE });
    expect(answer.body['youtubeUpload']).toBe('SOURCE_IS_YOUTUBE');
  });

  it.each([{ featureEnabled: false }, { killSwitch: true }])(
    'is refused with 403 before anything runs when %j',
    async (change) => {
      Object.assign(config, change);
      const answer = await call({ url: YOUTUBE });
      expect(answer).toMatchObject({
        status: 403,
        body: { errorCode: 'FEATURE_PLATFORM_CLOSED' },
      });
      expect(runner.read).not.toHaveBeenCalled();
    },
  );

  it('refuses a denied platform before fetching anything', async () => {
    config.deniedPlatforms = ['YOUTUBE'];
    const answer = await call({ url: YOUTUBE });
    expect(answer).toMatchObject({
      status: 422,
      body: { errorCode: HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED },
    });
    expect(runner.read).not.toHaveBeenCalled();
  });

  it('maps a source refusal to its code and status, with no other text', async () => {
    runner.read.mockRejectedValue(new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_IS_LIVE));
    const answer = await call({ url: YOUTUBE });
    expect(answer).toEqual({
      status: 422,
      body: {
        statusCode: 422,
        message: 'HIGHLIGHT_SOURCE_IS_LIVE',
        errorCode: 'HIGHLIGHT_SOURCE_IS_LIVE',
      },
    });
  });

  it.each([
    'http://169.254.169.254/latest/meta-data/',
    'http://claw-pg-live:5432/',
    'https://evil.example/a.m3u8',
    'file:///etc/passwd',
  ])('never fetches %s', async (url) => {
    expect((await call({ url })).status).toBe(422);
    expect(runner.read).not.toHaveBeenCalled();
  });

  it.each([{}, { url: '' }, { url: 'a'.repeat(2049) }, { url: YOUTUBE, extra: 1 }, { url: 5 }])(
    'refuses the body %j with 400',
    async (body) => {
      expect((await call(body)).status).toBe(400);
    },
  );

  it.each([
    ['nobody', 'FEATURE_NOT_PERMITTED'],
    ['locked', 'FEATURE_NOT_IN_PLAN'],
  ])('is new work: %s is refused with %s before anything is fetched', async (user, errorCode) => {
    expect(await call({ url: YOUTUBE }, user)).toMatchObject({ status: 403, body: { errorCode } });
    expect(runner.read).not.toHaveBeenCalled();
    expect(counters.size).toBe(0);
  });

  it('answers 503, never 403, when access cannot be checked', async () => {
    entitlements.getEntitlements.mockRejectedValueOnce(new Error('auth is down'));
    const answer = await call({ url: YOUTUBE });
    expect(answer).toMatchObject({
      status: 503,
      body: { errorCode: 'FEATURE_ACCESS_UNAVAILABLE' },
    });
    expect(runner.read).not.toHaveBeenCalled();
  });

  it('runs one probe per user at a time and at most three at once', async () => {
    const releases: (() => void)[] = [];
    runner.read.mockImplementation(
      () => new Promise((resolve) => releases.push(() => resolve(facts))),
    );
    const running = ['u1', 'u2', 'u3'].map((user) => call({ url: YOUTUBE }, user));
    await vi.waitFor(() => expect(releases).toHaveLength(3));
    expect((await call({ url: YOUTUBE }, 'u1')).status).toBe(429);
    expect((await call({ url: YOUTUBE }, 'u4')).body['errorCode']).toBe(
      HighlightErrorCode.HIGHLIGHT_CAPACITY,
    );
    for (const release of releases) release();
    expect((await Promise.all(running)).map((answer) => answer.status)).toEqual([200, 200, 200]);
  });
});

describe('at most 60 probes per user per UTC day', () => {
  afterEach(() => {
    vi.useRealTimers();
    Reflect.deleteProperty(config, 'probesPerUserPerDay');
  });

  it('takes the number from the policy when an administrator set one', async () => {
    Object.assign(config, { probesPerUserPerDay: 2 });
    expect(await probeTimes(3)).toEqual([200, 200, 429]);
  });

  async function probeTimes(times: number, user = 'alice'): Promise<number[]> {
    const statuses: number[] = [];
    for (let index = 0; index < times; index += 1) {
      statuses.push((await call({ url: YOUTUBE }, user)).status);
    }
    return statuses;
  }

  it('answers 60, then refuses the 61st with its own code before fetching', async () => {
    expect(new Set(await probeTimes(60))).toEqual(new Set([200]));
    runner.read.mockClear();

    const refused = await call({ url: YOUTUBE });

    expect(refused).toMatchObject({
      status: 429,
      body: { errorCode: 'HIGHLIGHT_DAILY_PROBE_LIMIT' },
    });
    expect(runner.read).not.toHaveBeenCalled();
    expect((await call({ url: YOUTUBE }, 'bob')).status).toBe(200);
  });

  it('counts a probe the source refused, and starts again on the next UTC day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-30T23:00:00.000Z'));
    runner.read.mockRejectedValue(new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_IS_LIVE));
    expect(new Set(await probeTimes(60))).toEqual(new Set([422]));
    expect((await call({ url: YOUTUBE })).status).toBe(429);

    vi.setSystemTime(new Date('2026-12-01T00:00:01.000Z'));

    expect((await call({ url: YOUTUBE })).status).toBe(422);
    // A counter outlives its own day and then goes by itself.
    for (const seconds of ttls.values()) {
      expect(seconds).toBeGreaterThanOrEqual(86_400);
      expect(seconds).toBeLessThanOrEqual(172_800);
    }
  });

  it('counts nothing while the feature is off', async () => {
    config.featureEnabled = false;
    await probeTimes(3);

    expect(counters.size).toBe(0);
  });

  it('fails closed when the counter cannot be kept', async () => {
    redisState.isDown = true;

    const refused = await call({ url: YOUTUBE });

    expect(refused).toMatchObject({
      status: 503,
      body: { errorCode: HighlightErrorCode.HIGHLIGHT_CAPACITY },
    });
    expect(runner.read).not.toHaveBeenCalled();
  });
});

describe('the probe on the worker', () => {
  const input = { url: YOUTUBE, userId: 'alice', maxSeconds: 900, deniedPlatforms: [] };

  afterEach(() => {
    secret.available = true;
  });

  it('inspects a source with no secret at all, and only signing needs one', async () => {
    secret.available = false;
    await expect(probes.inspect(input)).resolves.toMatchObject({
      source: { watchUrl: YOUTUBE },
      facts: { durationMs: 19_000 },
    });
    await expect(probes.probeDetailed(input)).rejects.toThrow('JWT_SECRET');
  });
});
