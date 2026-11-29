import { HighlightModelApiStyle, type HighlightPolicyConfig } from '@claw/shared-types';
import { z } from 'zod';

import { LivePlatform } from '../../../../generated/prisma';
import {
  HIGHLIGHT_CLIP_COUNT_CEILING,
  HIGHLIGHT_CLIP_MAX_MS_CEILING,
  HIGHLIGHT_CLIP_MIN_MS_FLOOR,
  HIGHLIGHT_JUDGES_MIN,
  HIGHLIGHT_PICKS_MAX,
  HIGHLIGHT_PICKS_MIN,
  HIGHLIGHT_SOURCE_SECONDS_CEILING,
  HIGHLIGHT_VISION_PICKS_MIN,
} from '../../contracts/constants/highlight-limits.constants';
import {
  HIGHLIGHT_ACTIVE_JOBS_CEILING,
  HIGHLIGHT_APPROVED_MAX_CEILING_MICRO_USD,
  HIGHLIGHT_CHAIN_MAX_MODELS,
  HIGHLIGHT_CLIP_RETENTION_DAYS_CEILING,
  HIGHLIGHT_CONCURRENT_JOBS_CEILING,
  HIGHLIGHT_CONNECTOR_PATTERN,
  HIGHLIGHT_DISK_BYTES_CEILING,
  HIGHLIGHT_FFMPEG_THREADS_CEILING,
  HIGHLIGHT_FIXED_HOLD_CEILING_MICRO_USD,
  HIGHLIGHT_JOB_RETENTION_DAYS_CEILING,
  HIGHLIGHT_JOB_RUN_HOURS_CEILING,
  HIGHLIGHT_JOBS_PER_DAY_CEILING,
  HIGHLIGHT_JOBS_PER_MONTH_CEILING,
  HIGHLIGHT_MODEL_NAME_PATTERN,
  HIGHLIGHT_OUTPUT_HEIGHTS,
  HIGHLIGHT_PLAN_SLUG_PATTERN,
  HIGHLIGHT_PLATFORM_BUDGET_CEILING_MICRO_USD,
  HIGHLIGHT_POLICY_MAX_PLANS,
  HIGHLIGHT_SOURCE_BYTES_CEILING,
  HIGHLIGHT_SOURCE_HEIGHT_CEILING,
  HIGHLIGHT_SOURCE_HEIGHT_FLOOR,
  HIGHLIGHT_SOURCE_RETENTION_HOURS_CEILING,
  HIGHLIGHT_USER_UPLOAD_CAP_CEILING,
  HIGHLIGHT_WORKER_SLOTS_CEILING,
  HIGHLIGHT_YOUTUBE_INSERT_CAP_CEILING,
} from '../constants/highlight-policy-schema.constants';
import { highlightPolicyRuleIssues } from '../utilities/highlight-policy-rules.utility';
import { wholeNumberBetween } from '../utilities/highlight-policy-number.utility';

export const highlightPlanPolicySchema = z.strictObject({
  enabled: z.boolean(),
  jobsPerMonth: wholeNumberBetween(0, HIGHLIGHT_JOBS_PER_MONTH_CEILING).nullable(),
  jobsPerDay: wholeNumberBetween(0, HIGHLIGHT_JOBS_PER_DAY_CEILING),
  concurrentJobs: wholeNumberBetween(0, HIGHLIGHT_CONCURRENT_JOBS_CEILING),
  maxSourceSeconds: wholeNumberBetween(1, HIGHLIGHT_SOURCE_SECONDS_CEILING),
  maxClips: wholeNumberBetween(1, HIGHLIGHT_CLIP_COUNT_CEILING),
  maxOutputHeight: z.number().pipe(z.literal(HIGHLIGHT_OUTPUT_HEIGHTS)),
  priceMicroUsdPerSourceMinute: wholeNumberBetween(0, HIGHLIGHT_FIXED_HOLD_CEILING_MICRO_USD),
  priceMicroUsdPerRendition: wholeNumberBetween(0, HIGHLIGHT_FIXED_HOLD_CEILING_MICRO_USD),
  maxStoredBytes: wholeNumberBetween(0, HIGHLIGHT_DISK_BYTES_CEILING),
});

const modelRefSchema = z.strictObject({
  connector: z.string().regex(HIGHLIGHT_CONNECTOR_PATTERN),
  model: z.string().regex(HIGHLIGHT_MODEL_NAME_PATTERN),
  style: z.enum(HighlightModelApiStyle),
});

const modelChainSchema = z.array(modelRefSchema).min(1).max(HIGHLIGHT_CHAIN_MAX_MODELS);

const policyShapeSchema = z.strictObject({
  featureEnabled: z.boolean(),
  killSwitch: z.boolean(),
  uploadsEnabled: z.boolean(),
  deniedPlatforms: z.array(z.enum(LivePlatform)).max(Object.keys(LivePlatform).length),
  plans: z
    .record(z.string().regex(HIGHLIGHT_PLAN_SLUG_PATTERN), highlightPlanPolicySchema)
    .refine(
      (plans) => Object.keys(plans).length <= HIGHLIGHT_POLICY_MAX_PLANS,
      'too many plan rows',
    ),
  defaultPlan: highlightPlanPolicySchema,
  minClipMs: wholeNumberBetween(HIGHLIGHT_CLIP_MIN_MS_FLOOR, HIGHLIGHT_CLIP_MAX_MS_CEILING),
  maxClipMs: wholeNumberBetween(HIGHLIGHT_CLIP_MIN_MS_FLOOR, HIGHLIGHT_CLIP_MAX_MS_CEILING),
  defaultClipMinMs: wholeNumberBetween(HIGHLIGHT_CLIP_MIN_MS_FLOOR, HIGHLIGHT_CLIP_MAX_MS_CEILING),
  defaultClipMaxMs: wholeNumberBetween(HIGHLIGHT_CLIP_MIN_MS_FLOOR, HIGHLIGHT_CLIP_MAX_MS_CEILING),
  defaultApprovedMaxMicroUsd: wholeNumberBetween(0, HIGHLIGHT_APPROVED_MAX_CEILING_MICRO_USD),
  maxApprovedMaxMicroUsd: wholeNumberBetween(0, HIGHLIGHT_APPROVED_MAX_CEILING_MICRO_USD),
  platformDailyBudgetMicroUsd: wholeNumberBetween(0, HIGHLIGHT_PLATFORM_BUDGET_CEILING_MICRO_USD),
  minPickedModels: wholeNumberBetween(HIGHLIGHT_PICKS_MIN, HIGHLIGHT_PICKS_MAX),
  maxPickedModels: wholeNumberBetween(HIGHLIGHT_PICKS_MIN, HIGHLIGHT_PICKS_MAX),
  minVisionModels: wholeNumberBetween(HIGHLIGHT_VISION_PICKS_MIN, HIGHLIGHT_PICKS_MAX),
  minJudgeModels: wholeNumberBetween(HIGHLIGHT_JUDGES_MIN, HIGHLIGHT_PICKS_MAX),
  maxActiveJobs: wholeNumberBetween(1, HIGHLIGHT_ACTIVE_JOBS_CEILING),
  workerSlots: wholeNumberBetween(1, HIGHLIGHT_WORKER_SLOTS_CEILING),
  ffmpegThreads: wholeNumberBetween(1, HIGHLIGHT_FFMPEG_THREADS_CEILING),
  maxSourceHeight: wholeNumberBetween(
    HIGHLIGHT_SOURCE_HEIGHT_FLOOR,
    HIGHLIGHT_SOURCE_HEIGHT_CEILING,
  ),
  maxSourceBytes: wholeNumberBetween(1, HIGHLIGHT_SOURCE_BYTES_CEILING),
  diskBudgetBytes: wholeNumberBetween(1, HIGHLIGHT_DISK_BYTES_CEILING),
  minFreeDiskBytes: wholeNumberBetween(0, HIGHLIGHT_DISK_BYTES_CEILING),
  sourceRetentionHours: wholeNumberBetween(1, HIGHLIGHT_SOURCE_RETENTION_HOURS_CEILING),
  clipRetentionDays: wholeNumberBetween(1, HIGHLIGHT_CLIP_RETENTION_DAYS_CEILING),
  jobRetentionDays: wholeNumberBetween(1, HIGHLIGHT_JOB_RETENTION_DAYS_CEILING),
  jobMaxRunHours: wholeNumberBetween(1, HIGHLIGHT_JOB_RUN_HOURS_CEILING),
  youtubeDailyInsertCap: wholeNumberBetween(0, HIGHLIGHT_YOUTUBE_INSERT_CAP_CEILING),
  userDailyUploadCap: wholeNumberBetween(0, HIGHLIGHT_USER_UPLOAD_CAP_CEILING),
  platformModelChains: z.strictObject({ vision: modelChainSchema, text: modelChainSchema }),
});

/**
 * `HighlightPolicyVersion.config`. The annotation pins the schema to the shared type: a key added to
 * HighlightPolicyConfig and not here stops the compile. Every object is strict, so an unknown key is
 * refused instead of silently dropped.
 */
export const highlightPolicySchema: z.ZodType<HighlightPolicyConfig> =
  policyShapeSchema.superRefine((config, ctx) => {
    for (const found of highlightPolicyRuleIssues(config)) {
      ctx.addIssue({ code: 'custom', path: found.path, message: found.message });
    }
  });
