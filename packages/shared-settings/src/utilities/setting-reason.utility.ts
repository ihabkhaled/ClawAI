import {
  SETTING_REASON_MAX_LENGTH,
  SETTING_REASON_MIN_LENGTH_DANGEROUS,
} from '../constants/setting.constants';
import { SettingDanger } from '../enums/setting-definition.enum';

export type SettingReasonCheck = { ok: true; reason: string } | { ok: false; message: string };

/** A dangerous setting needs a written reason of at least ten characters; any reason is capped. */
export function checkSettingReason(
  danger: SettingDanger,
  reason: string | undefined,
): SettingReasonCheck {
  const text = (reason ?? '').trim();
  if (text.length > SETTING_REASON_MAX_LENGTH) {
    return {
      ok: false,
      message: `The reason must be at most ${SETTING_REASON_MAX_LENGTH} characters`,
    };
  }
  if (danger === SettingDanger.Dangerous && text.length < SETTING_REASON_MIN_LENGTH_DANGEROUS) {
    return {
      ok: false,
      message: `A dangerous setting needs a reason of at least ${SETTING_REASON_MIN_LENGTH_DANGEROUS} characters`,
    };
  }
  return { ok: true, reason: text };
}
