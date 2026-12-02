// `POST /highlights/sources/probe` with the short cache on: a repeated click asks the site once, but
// every click still counts against the user's daily probe limit and the per-minute throttle is not
// bypassed. Only yt-dlp's answer, the policy, the entitlements and Redis are fakes.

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
import { HighlightAccessService } from '../../shared/services/highlight-access.service';
import { HighlightSourceProbeController } from '../controllers/highlight-source-probe.controller';
import { HighlightProbeRunnerManager } from '../managers/highlight-probe-runner.manager';
import { HighlightProbeCacheRepository } from '../repositories/highlight-probe-cache.repository';
import { HighlightProbeQuotaRepository } from '../repositories/highlight-probe-quota.repository';
import { HighlightProbeRouteService } from '../services/highlight-probe-route.service';
import { HighlightSourceProbeService } from '../services/highlight-source-probe.service';

vi.mock('../../../../app/config/app.config', () => ({
  AppConfig: { jwtSecret: () => 'j'.repeat(40) },
}));

class HeaderUserGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<{ user?: { id: string } }>();
    request.user = { id: 'alice' };
    return true;
  }
}

const YOUTUBE = 'https://www.youtube.com/watch?v=jNQXAC9IVRw';
const config = {
  featureEnabled: true,
  killSwitch: false,
  deniedPlatforms: [] as string[],
  probesPerUserPerDay: 3,
};
const values = new Map<string, string>();
const counters = new Map<string, number>();
const redis = {
  get: (key: string) => Promise.resolve(values.get(key) ?? null),
  set: (key: string, value: string) => {
    values.set(key, value);
    return Promise.resolve('OK');
  },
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
      expire: () => {
        queued.push(() => 1);
        return chain;
      },
      exec: () => Promise.resolve(queued.map((run) => [null, run()])),
    };
    return chain;
  },
};
const runner = { read: vi.fn() };
const facts = {
  durationMs: 19_000,
  title: 'Me at the zoo',
  width: 320,
  height: 240,
  reportedBytes: 1_000_000,
};

let app: INestApplication;
let base = '';

beforeAll(async () => {
  const testing = await Test.createTestingModule({
    controllers: [HighlightSourceProbeController],
    providers: [
      HighlightSourceProbeService,
      HighlightProbeRouteService,
      HighlightProbeQuotaRepository,
      HighlightProbeCacheRepository,
      HighlightAccessService,
      { provide: LIVE_REDIS_CLIENT, useValue: redis },
      { provide: HighlightProbeRunnerManager, useValue: runner },
      { provide: ShareLinkService, useValue: { follow: (value: unknown) => value } },
      {
        provide: HIGHLIGHT_POLICY_PORT,
        useValue: {
          active: () => Promise.resolve({ version: 1, config }),
          planPolicy: () => ({ enabled: true, maxSourceSeconds: 7200 }),
        },
      },
      { provide: HIGHLIGHT_PUBLICATION_PORT, useValue: { availability: () => 'AVAILABLE' } },
      {
        provide: ENTITLEMENTS_ADAPTER,
        useValue: {
          getEntitlements: () =>
            Promise.resolve({
              isAdmin: false,
              permissions: [Permission.HIGHLIGHTS_USE],
              plan: { slug: 'pro' },
              featureAccess: { HIGHLIGHTS: 'ENABLED' },
            }),
        },
      },
      { provide: APP_GUARD, useClass: HeaderUserGuard },
    ],
  }).compile();
  app = testing.createNestApplication({ logger: false });
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
});

afterAll(async () => {
  await app.close();
});

beforeEach(() => {
  runner.read.mockReset();
  runner.read.mockResolvedValue(facts);
  values.clear();
  counters.clear();
});

async function call() {
  const response = await fetch(`${base}/highlights/sources/probe`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url: YOUTUBE }),
  });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

describe('POST /highlights/sources/probe with the short cache', () => {
  it('asks the site once for four clicks, but the daily limit still counts every click', async () => {
    const answers = [await call(), await call(), await call(), await call()];
    expect(answers.map((answer) => answer.status)).toEqual([200, 200, 200, 429]);
    expect(answers[3]!.body['errorCode']).toBe('HIGHLIGHT_DAILY_PROBE_LIMIT');
    expect(runner.read).toHaveBeenCalledTimes(1);
  });

  it('answers a remembered block with the same code and does not ask the site again', async () => {
    runner.read.mockRejectedValue(
      new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_SERVER_BLOCKED),
    );
    const first = await call();
    const second = await call();
    expect(first.body['errorCode']).toBe('HIGHLIGHT_SOURCE_SERVER_BLOCKED');
    expect(second.body['errorCode']).toBe('HIGHLIGHT_SOURCE_SERVER_BLOCKED');
    expect(second.status).toBe(first.status);
    expect(runner.read).toHaveBeenCalledTimes(1);
  });
});
