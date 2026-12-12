import {
  defineRegistry,
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

import { FORMAT_ATTEMPTS_CEILING_PER_DAY } from '../../publication-format/constants/publication-format.constants';
import { TUNABLE_SETTINGS_SCOPE } from '../constants/tunable-settings.constants';

/**
 * Every admin-tunable number threads-service owns (rule 76, ADR-295, ADR-300). A default here is the value the
 * code used before the key became a setting, so the first deploy changes nothing. All three keys fail to their
 * default when the registry has never been readable: a Thread generation or a formatting pass is never refused
 * because settings could not be read, and the default is what production ran before the key existed.
 *
 * The board list rate limit (120 a minute) is deliberately NOT here: it is the argument of a `@Throttle`
 * decorator, evaluated once when the module loads, so it could not honestly be a Live setting.
 */
export const threadsSettingsRegistry = defineRegistry(TUNABLE_SETTINGS_SCOPE, {
  maxActiveGenerationsPerOwner: defineSetting({
    key: 'threads.maxActiveGenerationsPerOwner',
    type: SettingType.Int,
    default: 3,
    min: 1,
    max: 6,
    step: 1,
    unit: 'generations',
    description:
      'The most Thread generations one account may have queued or running at once. A new start above it is refused until one finishes or is cancelled; finished, failed and cancelled ones do not count. Each generation spends real money and holds a worker slot, so a higher number lets one account use more of both. Keep it at or below the per-owner running cap of the Thread generation service. Applies to the next start; running ones are never stopped. 3 is the value Threads ran with.',
    group: 'Generation',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  // ADR-298/299 shape: the default IS the maximum, so this number can only make the guard stricter. Raising it would
  // let a settings administrator lift a spend guard without a code review. The minimum is the daily limit of
  // counted passes (FORMAT_PASSES_PER_DAY = 3): below it the attempts cap would end a Thread's day before the pass limit does.
  formatAttemptsPerDay: defineSetting({
    key: 'threads.formatAttemptsPerDay',
    type: SettingType.Int,
    default: FORMAT_ATTEMPTS_CEILING_PER_DAY,
    min: 3,
    max: FORMAT_ATTEMPTS_CEILING_PER_DAY,
    step: 1,
    unit: 'attempts',
    description:
      'The most AI formatting model calls (a formatted pass or a skipped one) ONE Thread may cause in a rolling day. Counted per Thread, not per owner. It bounds the model cost of free skips: a skipped pass costs the owner nothing but still spends a call. 10 is the value Threads ran with and the highest allowed, so this number can only be lowered. Never below 3, the daily limit of formatted passes. Applies to the next pass.',
    group: 'Formatting',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  commentsPerMinute: defineSetting({
    key: 'threads.commentsPerMinute',
    type: SettingType.Int,
    default: 5,
    min: 1,
    max: 30,
    step: 1,
    unit: 'count',
    description:
      'The most comments and replies one signed-in user may post on Threads in any 60 seconds, across all Threads. A comment above it is refused with "too many comments". It is the spam brake on the comment box: lower slows a flood and also a genuine fast conversation; higher lets a bot post more before it is stopped. Applies to the next comment. 5 is the value Threads ran with.',
    group: 'Community',
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
});
