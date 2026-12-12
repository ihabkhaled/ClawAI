import {
  isValidSettingKey,
  SETTING_HISTORY_DEFAULT_LIMIT,
  settingResetRequestSchema,
  settingUpdateRequestSchema,
} from '@claw/shared-settings';
import { z } from 'zod';

import { TUNABLE_SETTINGS_HISTORY_MAX_LIMIT } from '../constants/tunable-settings.constants';

const REASON_REQUIRED = 'reason is required';

function hasReason(body: { reason?: string | undefined }): boolean {
  return (body.reason ?? '').trim().length > 0;
}

/** The wire shape comes from the shared package; every write here also demands a written reason. */
export const tunableSettingUpdateSchema = settingUpdateRequestSchema.refine(hasReason, {
  message: REASON_REQUIRED,
  path: ['reason'],
});

export const tunableSettingResetSchema = settingResetRequestSchema.refine(hasReason, {
  message: REASON_REQUIRED,
  path: ['reason'],
});

export const tunableSettingKeyParamSchema = z.strictObject({
  key: z.string().refine(isValidSettingKey, { message: 'key must look like <scope>.<name>' }),
});

export const tunableSettingHistoryQuerySchema = z.object({
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(TUNABLE_SETTINGS_HISTORY_MAX_LIMIT)
    .default(SETTING_HISTORY_DEFAULT_LIMIT),
});

export type TunableSettingUpdateDto = z.infer<typeof tunableSettingUpdateSchema>;
export type TunableSettingResetDto = z.infer<typeof tunableSettingResetSchema>;
export type TunableSettingKeyParamDto = z.infer<typeof tunableSettingKeyParamSchema>;
export type TunableSettingHistoryQueryDto = z.infer<typeof tunableSettingHistoryQuerySchema>;
