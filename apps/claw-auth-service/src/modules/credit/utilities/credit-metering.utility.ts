import { PAYG_ENABLED_SETTING_KEY } from '@claw/shared-constants';

import { type SystemSettingService } from '../../system-settings/services/system-setting.service';
import { PAYG_PILOT_USERS_SETTING_KEY } from '../constants/credit.constants';

/**
 * Is credit charged for this user? Every place that used to read the main switch asks here: the main switch, or,
 * while it is off, the pilot list (user ids, comma separated; absent or empty = nobody). The list never changes
 * the main switch.
 */
export async function isCreditChargingOn(
  settings: SystemSettingService,
  userId: string,
): Promise<boolean> {
  if (await settings.isEnabled(PAYG_ENABLED_SETTING_KEY, false)) {
    return true;
  }
  const pilots = (await settings.get(PAYG_PILOT_USERS_SETTING_KEY)) ?? '';
  return pilots.split(',').some((id) => id.trim() === userId && userId !== '');
}
