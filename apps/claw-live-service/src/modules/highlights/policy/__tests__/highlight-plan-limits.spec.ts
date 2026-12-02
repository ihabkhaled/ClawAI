import { createRequire } from 'node:module';

import { Global, type INestApplication, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { IS_PUBLIC_KEY } from '@claw/shared-auth';
import {
  type HighlightPlanLimitsResponse,
  type HighlightPlanPolicy,
  type HighlightPolicyConfig,
} from '@claw/shared-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HIGHLIGHT_POLICY_PORT } from '../../contracts/constants/highlight-tokens.constants';
import type { HighlightPolicyPort } from '../../contracts/ports/highlight-policy.port';
import { HIGHLIGHT_PLAN_LIMITS_CACHE_MS } from '../constants/highlight-plan-limits.constants';
import { HighlightPlansController } from '../controllers/highlight-plans.controller';
import { HighlightPlansModule } from '../highlight-plans.module';
import { highlightPolicySchema } from '../schemas/highlight-policy.schema';
import { HighlightPlanLimitsService } from '../services/highlight-plan-limits.service';
import { toHighlightPlanLimits } from '../utilities/highlight-plan-limits.utility';

const require = createRequire(import.meta.url);
const seeder = require('../../../../../prisma/seeders/highlight-policy.seeder.cjs') as {
  DEFAULT_POLICY_CONFIG: HighlightPolicyConfig;
};

const seeded = (): HighlightPolicyConfig => structuredClone(seeder.DEFAULT_POLICY_CONFIG);

describe('toHighlightPlanLimits', () => {
  it('lists the seeded plans in the contract order with the owner numbers and no admin or unlimited', () => {
    const view = toHighlightPlanLimits(3, seeded());

    expect(view.policyVersion).toBe(3);
    expect(view.plans.map((plan) => plan.slug)).toEqual([
      'free',
      'starter',
      'plus',
      'pro',
      'team',
      'scale',
      'trial',
    ]);
    expect(view.plans.map((plan) => [plan.slug, plan.jobsPerMonth, plan.maxSourceSeconds])).toEqual(
      [
        ['free', 10, 1800],
        ['starter', 20, 3600],
        ['plus', 40, 4500],
        ['pro', 80, 7200],
        ['team', 150, 14400],
        ['scale', 300, 14400],
        ['trial', 10, 1800],
      ],
    );
  });

  it('omits a disabled plan, orders other plans by name after scale and keeps null as unlimited', () => {
    const config = seeded();
    const base = config.plans['pro'] as HighlightPlanPolicy;
    config.plans['starter'] = { ...base, enabled: false };
    config.plans['zeta'] = { ...base, jobsPerMonth: null };
    config.plans['alpha'] = { ...base };

    const slugs = toHighlightPlanLimits(1, config).plans.map((plan) => plan.slug);

    expect(slugs).not.toContain('starter');
    expect(slugs.slice(-3)).toEqual(['alpha', 'trial', 'zeta']);
    expect(
      toHighlightPlanLimits(1, config).plans.find((p) => p.slug === 'zeta')?.jobsPerMonth,
    ).toBeNull();
  });

  it('carries limits only: no price, model chain, stored bytes or secret', () => {
    const text = JSON.stringify(toHighlightPlanLimits(1, seeded()));

    for (const forbidden of [
      'price',
      'platformModelChains',
      'maxStoredBytes',
      'connector',
      'token',
    ]) {
      expect(text.toLowerCase()).not.toContain(forbidden.toLowerCase());
    }
    expect(Object.keys(toHighlightPlanLimits(1, seeded()).plans[0] ?? {}).sort()).toEqual([
      'concurrentJobs',
      'enabled',
      'jobsPerDay',
      'jobsPerMonth',
      'maxClips',
      'maxOutputHeight',
      'maxSourceSeconds',
      'slug',
    ]);
  });

  it('is built from a policy the strict schema accepts', () => {
    const parsed = highlightPolicySchema.safeParse(seeded());
    expect(parsed.success).toBe(true);
  });
});

describe('HighlightPlanLimitsService', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const portOf = (active: HighlightPolicyPort['active']): HighlightPolicyPort =>
    ({ active }) as unknown as HighlightPolicyPort;

  it('reads the active policy once and serves it for 30 seconds, then reads again', async () => {
    const active = vi.fn().mockResolvedValue({ version: 5, config: seeded() });
    const service = new HighlightPlanLimitsService(portOf(active));

    const first = await service.limits();
    vi.advanceTimersByTime(HIGHLIGHT_PLAN_LIMITS_CACHE_MS - 1);
    await service.limits();
    expect(active).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(2);
    const next = await service.limits();
    expect(active).toHaveBeenCalledTimes(2);
    expect(next).toEqual(first);
  });

  it('shares one read between requests that arrive together', async () => {
    const active = vi.fn().mockResolvedValue({ version: 5, config: seeded() });
    const service = new HighlightPlanLimitsService(portOf(active));

    await Promise.all([service.limits(), service.limits(), service.limits()]);

    expect(active).toHaveBeenCalledTimes(1);
  });

  it('answers HIGHLIGHT_POLICY_UNAVAILABLE for any failure and never caches or replays numbers', async () => {
    const active = vi
      .fn()
      .mockResolvedValueOnce({ version: 5, config: seeded() })
      .mockRejectedValue(new Error('database down'));
    const service = new HighlightPlanLimitsService(portOf(active));
    await service.limits();
    vi.advanceTimersByTime(HIGHLIGHT_PLAN_LIMITS_CACHE_MS + 1);

    await expect(service.limits()).rejects.toMatchObject({ code: 'HIGHLIGHT_POLICY_UNAVAILABLE' });
    await expect(service.limits()).rejects.toMatchObject({ code: 'HIGHLIGHT_POLICY_UNAVAILABLE' });
    expect(active).toHaveBeenCalledTimes(3);
  });
});

describe('GET /highlights/plans over HTTP', () => {
  let app: INestApplication;
  let config: HighlightPolicyConfig;
  let failing: boolean;
  let base: string;

  beforeEach(async () => {
    config = seeded();
    failing = false;
    const policy = {
      active: () =>
        failing ? Promise.reject(new Error('no policy')) : Promise.resolve({ version: 9, config }),
    };

    @Global()
    @Module({
      providers: [{ provide: HIGHLIGHT_POLICY_PORT, useValue: policy }],
      exports: [HIGHLIGHT_POLICY_PORT],
    })
    class FakePolicyModule {}

    const testing = await Test.createTestingModule({
      // The real throttler, as the app mounts it globally: the route's own limit decides.
      imports: [
        ThrottlerModule.forRoot([{ ttl: 60_000, limit: 2500 }]),
        FakePolicyModule,
        HighlightPlansModule,
      ],
      providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
    }).compile();
    app = testing.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
  });

  afterEach(async () => {
    await app.close();
  });

  const get = async (): Promise<{ status: number; text: string }> => {
    const response = await fetch(`${base}/highlights/plans`);
    return { status: response.status, text: await response.text() };
  };

  it('answers a visitor with no credentials, also while the feature is switched off', async () => {
    config.featureEnabled = false;
    config.killSwitch = true;

    const { status, text } = await get();
    const body = JSON.parse(text) as HighlightPlanLimitsResponse;

    expect(status).toBe(200);
    expect(body.policyVersion).toBe(9);
    expect(body.plans.map((plan) => plan.slug).slice(0, 3)).toEqual(['free', 'starter', 'plus']);
    expect(text).not.toMatch(/price|admin|unlimited/iu);
  });

  it('answers 503 with a code and no numbers when the policy cannot be read', async () => {
    failing = true;

    const { status, text } = await get();

    expect(status).toBe(503);
    expect(JSON.parse(text)).toEqual({
      statusCode: 503,
      message: 'HIGHLIGHT_POLICY_UNAVAILABLE',
      errorCode: 'HIGHLIGHT_POLICY_UNAVAILABLE',
    });
  });

  it('stops a flood from one address with 429 after its limit', async () => {
    const statuses: number[] = [];
    for (let index = 0; index < 125; index += 1) statuses.push((await get()).status);

    expect(statuses.filter((status) => status === 200)).toHaveLength(120);
    expect(statuses.slice(120)).toEqual([429, 429, 429, 429, 429]);
  });

  it('is marked public and throttled per address', () => {
    const handler = HighlightPlansController.prototype.list;
    expect(Reflect.getMetadata(IS_PUBLIC_KEY, handler)).toBe(true);
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', handler)).toBe(120);
    expect(Reflect.getMetadata('THROTTLER:TTLdefault', handler)).toBe(60_000);
  });
});
