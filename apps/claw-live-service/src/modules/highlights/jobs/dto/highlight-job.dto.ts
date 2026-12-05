import {
  HighlightAspect,
  HighlightCategory,
  HighlightVisibility,
  Locale,
} from '@claw/shared-types';
import { z } from 'zod';

import {
  HIGHLIGHT_CLIP_COUNT_CEILING,
  HIGHLIGHT_CLIP_MAX_MS_CEILING,
  HIGHLIGHT_CLIP_MIN_MS_FLOOR,
  HIGHLIGHT_JOB_LIST_DEFAULT_LIMIT,
  HIGHLIGHT_JOB_LIST_MAX_LIMIT,
  HIGHLIGHT_PICKS_MAX,
  HIGHLIGHT_PICKS_MIN,
  HIGHLIGHT_STYLE_INSTRUCTIONS_MAX_CHARS,
  HIGHLIGHT_USER_NOTE_MAX_CHARS,
} from '../../contracts/constants/highlight-limits.constants';
import { HIGHLIGHT_PATH_ID_PATTERN } from '../../contracts/constants/highlight-storage.constants';
import {
  HIGHLIGHT_CURSOR_MAX_CHARS,
  HIGHLIGHT_ELIGIBILITY_MAX_MODELS,
  HIGHLIGHT_JOB_SEARCH_MAX_CHARS,
  HIGHLIGHT_PROBE_TOKEN_MAX_CHARS,
} from '../constants/highlight-job.constants';

export const highlightIdParamSchema = z.string().regex(HIGHLIGHT_PATH_ID_PATTERN);

export const highlightJobListQuerySchema = z.strictObject({
  cursor: z.string().min(1).max(HIGHLIGHT_CURSOR_MAX_CHARS).optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(HIGHLIGHT_JOB_LIST_MAX_LIMIT)
    .default(HIGHLIGHT_JOB_LIST_DEFAULT_LIMIT),
  // Absent keeps today's behaviour (every non-DELETING job): the owner-facing Active/Previous tabs.
  scope: z.enum(['ACTIVE', 'PREVIOUS']).optional(),
  search: z.string().trim().min(1).max(HIGHLIGHT_JOB_SEARCH_MAX_CHARS).optional(),
});

const clipLengthSchema = z
  .number()
  .int()
  .min(HIGHLIGHT_CLIP_MIN_MS_FLOOR)
  .max(HIGHLIGHT_CLIP_MAX_MS_CEILING);

export const highlightSettingsSchema = z.strictObject({
  outputLanguage: z.enum(Locale),
  aspect: z.enum(HighlightAspect),
  clipCount: z.number().int().min(1).max(HIGHLIGHT_CLIP_COUNT_CEILING),
  clipMinMs: clipLengthSchema,
  clipMaxMs: clipLengthSchema,
  categories: z.array(z.enum(HighlightCategory)).min(1).max(Object.keys(HighlightCategory).length),
  userNote: z.string().max(HIGHLIGHT_USER_NOTE_MAX_CHARS).nullable().optional(),
  styleInstructions: z.string().max(HIGHLIGHT_STYLE_INSTRUCTIONS_MAX_CHARS).nullable().optional(),
});

const modelRefSchema = z.strictObject({
  provider: z.string().min(1).max(64),
  model: z.string().min(1).max(200),
});

const modelPicksSchema = z.array(modelRefSchema).min(HIGHLIGHT_PICKS_MIN).max(HIGHLIGHT_PICKS_MAX);

export const highlightModelEligibilityBodySchema = z.strictObject({
  models: z.array(modelRefSchema).min(1).max(HIGHLIGHT_ELIGIBILITY_MAX_MODELS),
});

const publishSchema = z.strictObject({
  visibility: z.enum(HighlightVisibility),
  autoUpload: z.boolean(),
  youtubeAccountId: highlightIdParamSchema.nullable().optional(),
  madeForKids: z.boolean().nullable().optional(),
  paidPromotion: z.boolean().nullable().optional(),
  syntheticMedia: z.boolean().nullable().optional(),
  notifySubscribers: z.boolean().optional(),
});

const rightsSchema = z.strictObject({
  accepted: z.boolean(),
  rightsVersion: z.string().min(1).max(64),
});

const probeTokenSchema = z.string().min(1).max(HIGHLIGHT_PROBE_TOKEN_MAX_CHARS);
const approvedMaxSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const policyVersionSchema = z.number().int().min(1);

export const highlightEstimateBodySchema = z.strictObject({
  probeToken: probeTokenSchema,
  settings: highlightSettingsSchema,
  models: modelPicksSchema,
});

export const highlightCreateJobBodySchema = z.strictObject({
  probeToken: probeTokenSchema,
  settings: highlightSettingsSchema,
  models: modelPicksSchema,
  publish: publishSchema,
  rights: rightsSchema.optional(),
  approvedMaxMicroUsd: approvedMaxSchema,
  policyVersion: policyVersionSchema,
});

export const highlightResumeBodySchema = z.strictObject({
  approvedMaxMicroUsd: approvedMaxSchema,
  policyVersion: policyVersionSchema,
});

export const highlightAttestRightsBodySchema = rightsSchema;
