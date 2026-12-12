import type { SettingErrorBody } from '@claw/shared-settings';

import type { TunableSettingsFailure } from '../types/tunable-settings.types';

/**
 * A refusal from `@claw/shared-settings` as a failure the service's own exception class is built from. Only
 * `min`, `max` and `currentVersion` travel in the details (the generic page reads those three); nothing
 * else of the error body does.
 */
export function toTunableSettingsFailure(
  error: SettingErrorBody,
  status: number,
): TunableSettingsFailure {
  return {
    message: error.message,
    code: error.code,
    status,
    details: {
      ...(error.min === undefined ? {} : { min: error.min }),
      ...(error.max === undefined ? {} : { max: error.max }),
      ...(error.currentVersion === undefined ? {} : { currentVersion: error.currentVersion }),
    },
  };
}
