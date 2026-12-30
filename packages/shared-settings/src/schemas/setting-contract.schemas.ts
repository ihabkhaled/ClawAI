import { z } from 'zod';
import {
  SETTING_REASON_MAX_LENGTH,
  SETTING_REASON_MIN_LENGTH_DANGEROUS,
} from '../constants/setting.constants';
import { SettingAppliesAt, SettingDanger, SettingType } from '../enums/setting-definition.enum';
import { SettingErrorCode } from '../enums/setting-error-code.enum';
import { SettingChangeAction, SettingSource } from '../enums/setting-state.enum';
import type {
  SettingErrorBody,
  SettingHistoryEntry,
  SettingListResponse,
  SettingResetRequest,
  SettingUpdateRequest,
  SettingView,
} from '../types/setting-contract.types';

const wireValueSchema = z.union([z.number(), z.string(), z.boolean()]);
const wireBoundSchema = z.union([z.number(), z.string()]);
const versionSchema = z.number().int().min(0);

export const settingViewSchema: z.ZodType<SettingView> = z.strictObject({
  key: z.string().min(1),
  type: z.enum(SettingType).nullable(),
  value: wireValueSchema,
  default: wireValueSchema.nullable(),
  min: wireBoundSchema.nullable(),
  max: wireBoundSchema.nullable(),
  step: wireBoundSchema.nullable(),
  options: z.array(z.string()).nullable(),
  unit: z.string(),
  description: z.string(),
  group: z.string(),
  version: versionSchema,
  updatedAt: z.string().nullable(),
  updatedBy: z.string().nullable(),
  isDefault: z.boolean(),
  source: z.enum(SettingSource),
  danger: z.enum(SettingDanger),
  appliesAt: z.enum(SettingAppliesAt),
  canEdit: z.boolean(),
  orphan: z.boolean(),
  modelRole: z.string().optional(),
  redacted: z.boolean().optional(),
});

export const settingListResponseSchema: z.ZodType<SettingListResponse> = z.strictObject({
  scope: z.string().min(1),
  items: z.array(settingViewSchema),
});

/** A dangerous setting's reason is required and at least ten characters; any other is optional. */
export function settingReasonSchema(danger: SettingDanger): z.ZodType<string | undefined> {
  const text = z.string().trim().max(SETTING_REASON_MAX_LENGTH);
  return danger === SettingDanger.Dangerous
    ? text.min(SETTING_REASON_MIN_LENGTH_DANGEROUS)
    : text.optional();
}

export function buildSettingUpdateRequestSchema(
  danger: SettingDanger,
): z.ZodType<SettingUpdateRequest> {
  return z.strictObject({
    value: wireValueSchema,
    reason: settingReasonSchema(danger),
    expectedVersion: versionSchema,
  });
}

export function buildSettingResetRequestSchema(
  danger: SettingDanger,
): z.ZodType<SettingResetRequest> {
  return z.strictObject({
    reason: settingReasonSchema(danger),
    expectedVersion: versionSchema.optional(),
  });
}

export const settingUpdateRequestSchema = buildSettingUpdateRequestSchema(SettingDanger.None);
export const settingResetRequestSchema = buildSettingResetRequestSchema(SettingDanger.None);

export const settingHistoryEntrySchema: z.ZodType<SettingHistoryEntry> = z.strictObject({
  key: z.string().min(1),
  action: z.enum(SettingChangeAction),
  version: versionSchema,
  oldValue: z.string().nullable(),
  newValue: z.string().nullable(),
  reason: z.string(),
  actor: z.string(),
  createdAt: z.string(),
  redacted: z.boolean().optional(),
});

export const settingErrorBodySchema: z.ZodType<SettingErrorBody> = z.strictObject({
  code: z.enum(SettingErrorCode),
  message: z.string(),
  min: wireBoundSchema.nullable().optional(),
  max: wireBoundSchema.nullable().optional(),
  currentVersion: versionSchema.optional(),
});
