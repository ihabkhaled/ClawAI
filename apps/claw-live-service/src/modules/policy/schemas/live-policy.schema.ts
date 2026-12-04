import { z } from 'zod';

import { LivePlatform } from '../../../generated/prisma';
import {
  RECORDED_VIDEO_DEFAULT_MAX_SECONDS,
  RECORDED_VIDEO_MAX_SECONDS_CEILING,
} from '../../sources/constants/recorded-video.constants';
import {
  SERVER_PULL_DEFAULT_PLATFORMS,
  SERVER_PULL_PLATFORMS,
} from '../../sources/constants/server-pull.constants';
import {
  CONTEXT_BRIEF_DEFAULTS,
  LIVE_COUNCIL_DEFAULT_AGENT,
  LIVE_COUNCIL_MAX,
  LIVE_COUNCIL_MIN,
  LIVE_MODEL_CHAIN_MAX,
  LIVE_MODEL_CHAIN_MIN,
  LIVE_PLAN_CONCURRENT_SESSIONS_MAX,
  LIVE_TWITCH_CLIENT_ID_PATTERN,
} from '../constants/live-policy.constants';

/**
 * Per-plan price, free quota and limits. Money is integer micro-USD (rule 28). The two limits are
 * optional: a row without them keeps the platform-wide value (LivePlanFeatureLimits).
 */
export const livePlanPolicySchema = z.object({
  freeSecondsPerMonth: z.number().int().min(0),
  paidMicroUsdPerMinute: z.number().int().min(0),
  /** Longest recorded video this plan may play along with, in seconds. 0 = none. */
  recordedVideoMaxSeconds: z
    .number()
    .int()
    .min(0)
    .max(RECORDED_VIDEO_MAX_SECONDS_CEILING)
    .optional(),
  /** Live sessions one user of this plan may run at once. */
  maxConcurrentSessions: z.number().int().min(1).max(LIVE_PLAN_CONCURRENT_SESSIONS_MAX).optional(),
});

/** A cheap model the platform pays for; walked in order, first answer wins. */
export const liveModelRefSchema = z.object({
  connector: z.string().min(1),
  model: z.string().min(1),
  style: z.enum(['OPENAI_COMPAT', 'OLLAMA']),
});

const liveModelChainSchema = z
  .array(liveModelRefSchema)
  .min(LIVE_MODEL_CHAIN_MIN)
  .max(LIVE_MODEL_CHAIN_MAX);

/**
 * The versioned admin policy (LivePolicyVersion.config). Seeded as v1 by
 * prisma/seeders/live-policy.seeder.cjs; every change is a new version.
 */
export const livePolicySchema = z.object({
  featureEnabled: z.boolean(),
  killSwitch: z.boolean(),
  plans: z.record(z.string(), livePlanPolicySchema),
  defaultPlan: livePlanPolicySchema,
  visionBilling: z.enum(['ACTUAL_COST', 'INCLUDED']),
  graceSeconds: z.number().int().min(0).max(600),
  maxActiveStreams: z.number().int().min(0),
  maxSessionsPerUser: z.number().int().min(1),
  sessionsPerUserPerHour: z.number().int().min(1),
  dailyBudgetMicroUsd: z.number().int().min(0),
  budgetSoftStopPercent: z.number().int().min(1).max(100),
  summaryModelChain: liveModelChainSchema,
  visionModelChain: liveModelChainSchema,
  /**
   * 1..3 extra agents that each draft the summary, highlights and report; the main model
   * (summaryModelChain) merges the drafts. Absent in versions saved before 2026-11-26: one agent.
   */
  councilModelChain: z
    .array(liveModelRefSchema)
    .min(LIVE_COUNCIL_MIN)
    .max(LIVE_COUNCIL_MAX)
    .default([{ ...LIVE_COUNCIL_DEFAULT_AGENT }]),
  /**
   * Platforms the server reads itself (shared run, any device). Absent in versions saved before
   * 2026-11-23, so it defaults on; an empty list turns server pull off (browser capture only).
   */
  serverPullPlatforms: z
    .array(z.nativeEnum(LivePlatform))
    .refine(
      (platforms) => platforms.every((platform) => SERVER_PULL_PLATFORMS.includes(platform)),
      {
        message: 'Only platforms with a server-pull resolver can be enabled',
      },
    )
    .default([...SERVER_PULL_DEFAULT_PLATFORMS]),
  /**
   * Twitch's public web-player client id (server pull). Absent or empty falls back to the
   * LIVE_TWITCH_CLIENT_ID env value for one release (2026-11-30).
   */
  twitchClientId: z.string().regex(LIVE_TWITCH_CLIENT_ID_PATTERN).optional(),
  /**
   * Longest recorded video the server downloads and plays along (ADR-221 batch 6, owner decision
   * 2026-11-24: 3 hours). 0 turns recorded videos off; absent in older versions = the 3-hour default.
   */
  /**
   * The research-backed context card (2026-11-29, owner: "research with hundreds of key words").
   * Platform-paid, so the budgets are policy. Absent in older versions = the defaults.
   */
  contextBrief: z
    .object({
      enabled: z.boolean(),
      maxKeywords: z.number().int().min(20).max(500),
      maxQueries: z.number().int().min(1).max(12),
      researchDepth: z.number().int().min(0).max(5),
      refreshSeconds: z.number().int().min(300).max(7_200),
      minTranscriptChars: z.number().int().min(100).max(20_000),
    })
    .default({ ...CONTEXT_BRIEF_DEFAULTS }),
  recordedVideoMaxSeconds: z
    .number()
    .int()
    .min(0)
    .max(RECORDED_VIDEO_MAX_SECONDS_CEILING)
    .default(RECORDED_VIDEO_DEFAULT_MAX_SECONDS),
  /**
   * Kill switch of chat link analysis (`modules/media-links`, ADR-271). Absent means on. Optional
   * and seeded by nothing: an older image drops it.
   */
  chatMediaLinksEnabled: z.boolean().optional(),
});
