import {
  defineRegistry,
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

import { CHUNKED_UPLOAD_OPEN_SESSIONS_CEILING } from '../../files/constants/chunked-upload.constants';
import { TUNABLE_SETTINGS_SCOPE } from '../constants/tunable-settings.constants';

/**
 * Every admin-tunable number file-service owns (rule 76, ADR-295, ADR-300). A default here is the value the code
 * used before the key became a setting, so the first deploy changes nothing.
 *
 * The open-session cap can only be lowered. Chunks staged by an open session are not scanned until `complete`
 * (rule 73), so the cap, the declared size (50 MB) and the session lifetime (24 h) together bound what a user can
 * park on disk unscanned: raising it would loosen a security bound, so the maximum equals the default and an
 * admin can only make the limit stricter. It fails to its default, never refuses: a refusal would lock every
 * large upload out because a settings read failed, and the default is the number production ran with.
 */
export const fileSettingsRegistry = defineRegistry(TUNABLE_SETTINGS_SCOPE, {
  chunkedUploadMaxOpenSessionsPerUser: defineSetting({
    key: 'file.chunkedUploadMaxOpenSessionsPerUser',
    type: SettingType.Int,
    default: CHUNKED_UPLOAD_OPEN_SESSIONS_CEILING,
    min: 2,
    max: CHUNKED_UPLOAD_OPEN_SESSIONS_CEILING,
    step: 1,
    unit: 'count',
    description:
      'How many large (chunked) uploads one user may have open at once. At the limit, the next upload is refused until the user finishes or cancels one; other users are not affected. Parked chunks are not virus-scanned until an upload completes, so this number bounds the unscanned data one account can hold. 10 is the value file-service ran with and the highest allowed: it can only be lowered. A change applies to the next upload started; uploads already open are kept.',
    group: 'Anti-abuse',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
});
