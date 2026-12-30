import { ComposerEffort } from '@/enums/composer-effort.enum';

/** Read by the server's effort interceptor; only sent once the user picks a level. */
export const COMPOSER_EFFORT_HEADER = 'X-Claw-Effort';

/** Every chat surface posts under this path, so this one prefix covers all of them. */
export const COMPOSER_EFFORT_PATH_PREFIX = '/chat-';

export const COMPOSER_EFFORT_STORAGE_KEY = 'claw.composer-effort';

export const COMPOSER_EFFORT_OPTIONS = [
  {
    value: ComposerEffort.INSTANT,
    labelKey: 'chat.composerMenu.effortInstant',
    hintKey: 'chat.composerMenu.effortInstantHint',
  },
  {
    value: ComposerEffort.LOW,
    labelKey: 'chat.composerMenu.effortLow',
    hintKey: 'chat.composerMenu.effortLowHint',
  },
  {
    value: ComposerEffort.MEDIUM,
    labelKey: 'chat.composerMenu.effortMedium',
    hintKey: 'chat.composerMenu.effortMediumHint',
  },
  {
    value: ComposerEffort.HIGH,
    labelKey: 'chat.composerMenu.effortHigh',
    hintKey: 'chat.composerMenu.effortHighHint',
  },
  {
    value: ComposerEffort.EXTRA_HIGH,
    labelKey: 'chat.composerMenu.effortExtraHigh',
    hintKey: 'chat.composerMenu.effortExtraHighHint',
  },
  {
    value: ComposerEffort.MAX,
    labelKey: 'chat.composerMenu.effortMax',
    hintKey: 'chat.composerMenu.effortMaxHint',
  },
] as const;
