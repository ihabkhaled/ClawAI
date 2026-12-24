import {
  HIGHLIGHT_PLATFORM_CHAIN_MAX_MODELS,
  HighlightModelApiStyle,
  type HighlightNumberBound,
  type HighlightPolicySettings,
} from '@claw/shared-types';
import { z } from 'zod';

import { LivePlatform } from '../../../../generated/prisma';
import { HIGHLIGHT_POLICY_BOUNDS } from '../constants/highlight-policy-bounds.constants';
import {
  HIGHLIGHT_CONNECTOR_PATTERN,
  HIGHLIGHT_MODEL_NAME_PATTERN,
  HIGHLIGHT_OUTPUT_HEIGHTS,
  HIGHLIGHT_PLAN_SLUG_PATTERN,
  HIGHLIGHT_POLICY_MAX_PLANS,
} from '../constants/highlight-policy-schema.constants';
import { highlightPolicyRuleIssues } from '../utilities/highlight-policy-rules.utility';
import { wholeNumberBetween } from '../utilities/highlight-policy-number.utility';

const { global, plan, added } = HIGHLIGHT_POLICY_BOUNDS;
const within = (bound: HighlightNumberBound): z.ZodNumber =>
  wholeNumberBetween(bound.min, bound.max);

export const highlightPlanPolicySchema = z.strictObject({
  enabled: z.boolean(),
  jobsPerMonth: within(plan.jobsPerMonth).nullable(),
  jobsPerDay: within(plan.jobsPerDay),
  concurrentJobs: within(plan.concurrentJobs),
  maxSourceSeconds: within(plan.maxSourceSeconds),
  maxClips: within(plan.maxClips),
  maxOutputHeight: z.number().pipe(z.literal(HIGHLIGHT_OUTPUT_HEIGHTS)),
  priceMicroUsdPerSourceMinute: within(plan.priceMicroUsdPerSourceMinute),
  priceMicroUsdPerRendition: within(plan.priceMicroUsdPerRendition),
  maxStoredBytes: within(plan.maxStoredBytes),
});

const modelRefSchema = z.strictObject({
  connector: z.string().regex(HIGHLIGHT_CONNECTOR_PATTERN),
  model: z.string().regex(HIGHLIGHT_MODEL_NAME_PATTERN),
  style: z.enum(HighlightModelApiStyle),
});

const modelChainSchema = z.array(modelRefSchema).min(1).max(HIGHLIGHT_PLATFORM_CHAIN_MAX_MODELS);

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
  minClipMs: within(global.minClipMs),
  maxClipMs: within(global.maxClipMs),
  defaultClipMinMs: within(global.defaultClipMinMs),
  defaultClipMaxMs: within(global.defaultClipMaxMs),
  defaultApprovedMaxMicroUsd: within(global.defaultApprovedMaxMicroUsd),
  maxApprovedMaxMicroUsd: within(global.maxApprovedMaxMicroUsd),
  platformDailyBudgetMicroUsd: within(global.platformDailyBudgetMicroUsd),
  minPickedModels: within(global.minPickedModels),
  maxPickedModels: within(global.maxPickedModels),
  minVisionModels: within(global.minVisionModels),
  minJudgeModels: within(global.minJudgeModels),
  maxActiveJobs: within(global.maxActiveJobs),
  workerSlots: within(global.workerSlots),
  ffmpegThreads: within(global.ffmpegThreads),
  maxSourceHeight: within(global.maxSourceHeight),
  maxSourceBytes: within(global.maxSourceBytes),
  diskBudgetBytes: within(global.diskBudgetBytes),
  minFreeDiskBytes: within(global.minFreeDiskBytes),
  sourceRetentionHours: within(global.sourceRetentionHours),
  clipRetentionDays: within(global.clipRetentionDays),
  jobRetentionDays: within(global.jobRetentionDays),
  jobMaxRunHours: within(global.jobMaxRunHours),
  youtubeDailyInsertCap: within(global.youtubeDailyInsertCap),
  userDailyUploadCap: within(global.userDailyUploadCap),
  platformModelChains: z.strictObject({
    vision: modelChainSchema,
    text: modelChainSchema,
    // Added after version 1, never seeded: absent = file-service's own speech ranking. An older
    // server refuses a version that names them, like the added numbers below.
    speech: modelChainSchema.optional(),
    speechClip: modelChainSchema.optional(),
  }),
  // Added after version 1 and never written on their own: an older server refuses unknown keys.
  platformFreeDailyBudgetMicroUsd: within(added.platformFreeDailyBudgetMicroUsd).optional(),
  probesPerUserPerDay: within(added.probesPerUserPerDay).optional(),
  resultRetentionHours: within(added.resultRetentionHours).optional(),
  maxUploadBytes: within(added.maxUploadBytes).optional(),
  maxOpenUploadBytesPerUser: within(added.maxOpenUploadBytesPerUser).optional(),
  freeMaxOpenUploadBytesPerUser: within(added.freeMaxOpenUploadBytesPerUser).optional(),
  freeUploadSharePercent: within(added.freeUploadSharePercent).optional(),
  failedUploadRetentionHours: within(added.failedUploadRetentionHours).optional(),
  partialUploadRetentionHours: within(added.partialUploadRetentionHours).optional(),
  uploadsPerDayFloor: within(added.uploadsPerDayFloor).optional(),
  youtubeMaxAccountsPerUser: within(added.youtubeMaxAccountsPerUser).optional(),
  youtubeOpenPublicationsPerUser: within(added.youtubeOpenPublicationsPerUser).optional(),
  maxSearchesPerJob: within(added.maxSearchesPerJob).optional(),
  candidatesPerClip: within(added.candidatesPerClip).optional(),
  maxCandidates: within(added.maxCandidates).optional(),
  unpaidDailyLimitMicroUsd: within(added.unpaidDailyLimitMicroUsd).optional(),
  youtubeScheduleMaxGapMinutes: within(added.youtubeScheduleMaxGapMinutes).optional(),
  youtubeScheduleMinLeadMinutes: within(added.youtubeScheduleMinLeadMinutes).optional(),
  youtubeScheduleLateLeadMinutes: within(added.youtubeScheduleLateLeadMinutes).optional(),
  youtubeScheduleMaxDaysAhead: within(added.youtubeScheduleMaxDaysAhead).optional(),
  tiktokScheduleMaxGapMinutes: within(added.tiktokScheduleMaxGapMinutes).optional(),
  tiktokDefaultGapMinutes: within(added.tiktokDefaultGapMinutes).optional(),
  tiktokScheduleMaxHoldHours: within(added.tiktokScheduleMaxHoldHours).optional(),
  tiktokScheduleLateGraceMinutes: within(added.tiktokScheduleLateGraceMinutes).optional(),
  tiktokDailyPostsPerAccount: within(added.tiktokDailyPostsPerAccount).optional(),
  tiktokMaxAccountsPerUser: within(added.tiktokMaxAccountsPerUser).optional(),
  tiktokMaxPendingPostsPerUser: within(added.tiktokMaxPendingPostsPerUser).optional(),
  tiktokMaxHeldBytes: within(added.tiktokMaxHeldBytes).optional(),
  tiktokPullUrlMinutes: within(added.tiktokPullUrlMinutes).optional(),
  tiktokMaxPostAttempts: within(added.tiktokMaxPostAttempts).optional(),
  tiktokProcessingTimeoutHours: within(added.tiktokProcessingTimeoutHours).optional(),
  tiktokRetryDelayMinutes: within(added.tiktokRetryDelayMinutes).optional(),
  providerWordMinMatchPercent: within(added.providerWordMinMatchPercent).optional(),
  wordTimingEnabled: z.boolean().optional(),
  fileSourceEnabled: z.boolean().optional(),
  youtubeDownloadScopeEnabled: z.boolean().optional(),
  youtubeDownloadEnabled: z.boolean().optional(),
});

/**
 * `HighlightPolicyVersion.config`. The annotation pins the schema to the shared type: a key added to
 * HighlightPolicySettings and not here stops the compile. Every object is strict, so an unknown key is
 * refused instead of silently dropped.
 */
export const highlightPolicySchema: z.ZodType<HighlightPolicySettings> =
  policyShapeSchema.superRefine((config, ctx) => {
    for (const found of highlightPolicyRuleIssues(config)) {
      ctx.addIssue({ code: 'custom', path: found.path, message: found.message });
    }
  });
