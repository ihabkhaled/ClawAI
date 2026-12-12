import {
  isValidSettingKey,
  SETTING_HISTORY_DEFAULT_LIMIT,
  settingResetRequestSchema,
  settingUpdateRequestSchema,
} from '@claw/shared-settings';
import { z } from 'zod';

import {
  TUNABLE_SETTINGS_HISTORY_MAX_LIMIT,
  TUNABLE_SETTINGS_KEY_PARAM_MESSAGE,
  TUNABLE_SETTINGS_REASON_REQUIRED_MESSAGE,
} from '../constants/tunable-settings.constants';

function hasReason(body: { reason?: string | undefined }): boolean {
  return (body.reason ?? '').trim().length > 0;
}

/** The wire shape comes from `@claw/shared-settings`; every write here also demands a written reason. */
export const tunableSettingUpdateSchema = settingUpdateRequestSchema.refine(hasReason, {
  message: TUNABLE_SETTINGS_REASON_REQUIRED_MESSAGE,
  path: ['reason'],
});

export const tunableSettingResetSchema = settingResetRequestSchema.refine(hasReason, {
  message: TUNABLE_SETTINGS_REASON_REQUIRED_MESSAGE,
  path: ['reason'],
});

export const tunableSettingKeyParamSchema = z.strictObject({
  key: z.string().refine(isValidSettingKey, { message: TUNABLE_SETTINGS_KEY_PARAM_MESSAGE }),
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
