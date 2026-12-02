import { createRequire } from 'node:module';

import type { HighlightPlanPolicy, HighlightPolicyConfig } from '@claw/shared-types';
import { describe, expect, it } from 'vitest';

import {
  HIGHLIGHT_ADMIN_PLAN_SLUG,
  HIGHLIGHT_FREE_PLAN_SLUG,
} from '../constants/highlight-policy.constants';
import {
  HIGHLIGHT_CLIP_COUNT_CEILING,
  HIGHLIGHT_SOURCE_SECONDS_CEILING,
} from '../constants/highlight-limits.constants';

const require = createRequire(import.meta.url);
const seeder = require('../../../../../prisma/seeders/highlight-policy.seeder.cjs') as {
  DEFAULT_POLICY_CONFIG: HighlightPolicyConfig;
};

// An exhaustive record: adding a key to the shared type breaks the compile here until the seed and
// this list know it.
const POLICY_KEYS: Record<keyof HighlightPolicyConfig, true> = {
  featureEnabled: true,
  killSwitch: true,
  uploadsEnabled: true,
  deniedPlatforms: true,
  plans: true,
  defaultPlan: true,
  minClipMs: true,
  maxClipMs: true,
  defaultClipMinMs: true,
  defaultClipMaxMs: true,
  defaultApprovedMaxMicroUsd: true,
  maxApprovedMaxMicroUsd: true,
  platformDailyBudgetMicroUsd: true,
  minPickedModels: true,
  maxPickedModels: true,
  minVisionModels: true,
  minJudgeModels: true,
  maxActiveJobs: true,
  workerSlots: true,
  ffmpegThreads: true,
  maxSourceHeight: true,
  maxSourceBytes: true,
  diskBudgetBytes: true,
  minFreeDiskBytes: true,
  sourceRetentionHours: true,
  clipRetentionDays: true,
  jobRetentionDays: true,
  jobMaxRunHours: true,
  youtubeDailyInsertCap: true,
  userDailyUploadCap: true,
  platformModelChains: true,
};

const PLAN_KEYS: Record<keyof HighlightPlanPolicy, true> = {
  enabled: true,
  jobsPerMonth: true,
  jobsPerDay: true,
  concurrentJobs: true,
  maxSourceSeconds: true,
  maxClips: true,
  maxOutputHeight: true,
  priceMicroUsdPerSourceMinute: true,
  priceMicroUsdPerRendition: true,
  maxStoredBytes: true,
};

const GIB = 1024 ** 3;
const config = seeder.DEFAULT_POLICY_CONFIG;

describe('Highlight policy seed (version 1)', () => {
  it('has exactly the keys of HighlightPolicyConfig and of every plan row', () => {
    expect(Object.keys(config).sort()).toEqual(Object.keys(POLICY_KEYS).sort());
    for (const plan of [...Object.values(config.plans), config.defaultPlan]) {
      expect(Object.keys(plan).sort()).toEqual(Object.keys(PLAN_KEYS).sort());
    }
  });

  it('is seeded off until an administrator turns it on', () => {
    expect(config.featureEnabled).toBe(false);
    expect(config.killSwitch).toBe(false);
    expect(config.uploadsEnabled).toBe(false);
  });

  it('prices processing at 12000 and a rendition at 30000 micro-USD, zero only on the free plan', () => {
    for (const [slug, plan] of Object.entries(config.plans)) {
      if (slug === HIGHLIGHT_FREE_PLAN_SLUG) {
        expect(plan.priceMicroUsdPerSourceMinute).toBe(0);
        expect(plan.priceMicroUsdPerRendition).toBe(0);
      } else {
        expect(plan.priceMicroUsdPerSourceMinute).toBe(12_000);
        expect(plan.priceMicroUsdPerRendition).toBe(30_000);
      }
    }
  });

  it('gives the plans the lead table', () => {
    const row = (slug: string): HighlightPlanPolicy => {
      const plan = config.plans[slug];
      if (!plan) throw new Error(`no ${slug}`);
      return plan;
    };
    expect([
      row('free').jobsPerMonth,
      row('free').maxSourceSeconds / 60,
      row('free').maxClips,
    ]).toEqual([10, 30, 3]);
    expect(row('free').maxOutputHeight).toBe(720);
    expect([
      row('starter').jobsPerMonth,
      row('starter').maxSourceSeconds / 60,
      row('starter').maxClips,
    ]).toEqual([20, 60, 5]);
    // A trial gets Free's jobs and video length (ADR-256) with the paid plans' clip count and price.
    expect([row('trial').jobsPerMonth, row('trial').maxSourceSeconds / 60]).toEqual([10, 30]);
    expect(row('trial')).toEqual({
      ...row('starter'),
      jobsPerMonth: 10,
      maxSourceSeconds: 1800,
    });
    expect([
      row('plus').jobsPerMonth,
      row('plus').maxSourceSeconds / 60,
      row('plus').maxClips,
    ]).toEqual([40, 75, 10]);
    expect(row('plus').maxOutputHeight).toBe(720);
    expect([
      row('pro').jobsPerMonth,
      row('pro').maxSourceSeconds / 60,
      row('pro').maxClips,
    ]).toEqual([80, 120, 20]);
    expect(row('pro').maxOutputHeight).toBe(1080);
    expect([
      row('team').jobsPerMonth,
      row('team').maxSourceSeconds / 60,
      row('team').maxClips,
    ]).toEqual([150, 240, 30]);
    expect(row('team').concurrentJobs).toBe(2);
    expect(row('scale')).toEqual({ ...row('team'), jobsPerMonth: 300 });
    expect([row('unlimited').jobsPerMonth, row('unlimited').maxSourceSeconds / 60]).toEqual([
      null,
      240,
    ]);
  });

  it('has an admin row, and a disabled default plan so an unknown plan is refused', () => {
    expect(config.plans[HIGHLIGHT_ADMIN_PLAN_SLUG]?.enabled).toBe(true);
    expect(config.defaultPlan.enabled).toBe(false);
    expect(config.deniedPlatforms).toEqual([]);
  });

  it('keeps every plan within the code ceilings and the disk and job limits', () => {
    for (const plan of Object.values(config.plans)) {
      expect(plan.maxSourceSeconds).toBeLessThanOrEqual(HIGHLIGHT_SOURCE_SECONDS_CEILING);
      expect(plan.maxClips).toBeLessThanOrEqual(HIGHLIGHT_CLIP_COUNT_CEILING);
      expect(plan.jobsPerDay).toBe(3);
      expect(plan.maxStoredBytes).toBe(10 * GIB);
      expect([720, 1080]).toContain(plan.maxOutputHeight);
    }
    expect(config.diskBudgetBytes).toBe(100 * GIB);
    expect(config.minFreeDiskBytes).toBe(20 * GIB);
    expect(config.maxSourceBytes).toBe(8 * GIB);
    expect(config.maxActiveJobs).toBe(2);
    expect(config.workerSlots).toBe(1);
    expect(config.ffmpegThreads).toBe(2);
  });

  it('holds the clip, spend, retention and quota defaults of the lead decisions', () => {
    expect([config.minClipMs, config.maxClipMs]).toEqual([15_000, 180_000]);
    expect([config.defaultClipMinMs, config.defaultClipMaxMs]).toEqual([20_000, 60_000]);
    expect(config.defaultApprovedMaxMicroUsd).toBe(50_000_000);
    expect(config.maxApprovedMaxMicroUsd).toBe(100_000_000);
    expect([config.minPickedModels, config.maxPickedModels]).toEqual([3, 5]);
    expect([config.minVisionModels, config.minJudgeModels]).toEqual([0, 2]);
    expect([
      config.sourceRetentionHours,
      config.clipRetentionDays,
      config.jobRetentionDays,
    ]).toEqual([24, 7, 90]);
    expect([config.youtubeDailyInsertCap, config.userDailyUploadCap]).toEqual([100, 10]);
    expect(config.maxSourceHeight).toBe(1080);
  });

  it('names a vision chain and a text chain, and has no secret', () => {
    expect(config.platformModelChains.vision.length).toBeGreaterThan(0);
    expect(config.platformModelChains.text.length).toBeGreaterThan(0);
    expect(JSON.stringify(config)).not.toMatch(/secret|token|key/iu);
  });
});
