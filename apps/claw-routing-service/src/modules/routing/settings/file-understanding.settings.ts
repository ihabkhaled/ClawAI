import {
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  type SettingDefinition,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

/** Settings of short-message file understanding (rules/76), registered in `routingSettingsRegistry`. */
const GROUP = 'File request understanding';

function int(
  key: string,
  [value, min, max]: readonly [number, number, number],
  unit: string,
  description: string,
): SettingDefinition<SettingType.Int> {
  return defineSetting({
    key,
    type: SettingType.Int,
    default: value,
    min,
    max,
    step: 1,
    unit,
    description,
    group: GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  });
}

export const fileUnderstandingSettings = {
  fileIntentEnabled: defineSetting({
    key: 'routing.fileIntentEnabled',
    type: SettingType.Bool,
    default: true,
    unit: 'on/off',
    description:
      'Understand short file requests (action, source, format) from the message and the files of the chat. Off: routing classifies turns as before.',
    group: GROUP,
    appliesAt: SettingAppliesAt.Live,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  turnIntentTimeoutMs: int(
    'routing.turnIntentTimeoutMs',
    [5_000, 1_000, 15_000],
    'ms',
    'Longest wait for the models that read what a message asks for. After it, keywords decide.',
  ),
  turnIntentAttemptTimeoutMs: int(
    'routing.turnIntentAttemptTimeoutMs',
    [3_500, 500, 15_000],
    'ms',
    'Longest wait for one model that reads what a message asks for, before the next one is tried.',
  ),
  fileIntentMaxOps: int(
    'routing.fileIntentMaxOps',
    [6, 1, 12],
    'operations',
    'Most operations one file request may hold. More is asked about, never cut silently.',
  ),
  fileIntentMaxSources: int(
    'routing.fileIntentMaxSources',
    [10, 1, 50],
    'items',
    'Most files and links of a chat that the classifier is told about, newest first.',
  ),
  fileIntentAskConfidencePercent: int(
    'routing.fileIntentAskConfidencePercent',
    [60, 0, 100],
    '%',
    'Below this confidence the file part of a classification is ignored.',
  ),
  fileFallbackMaxChars: int(
    'routing.fileFallbackMaxChars',
    [160, 20, 1_000],
    'characters',
    'When no model answers, only a message this short can start a file.',
  ),
  fileFallbackMaxWords: int(
    'routing.fileFallbackMaxWords',
    [14, 1, 40],
    'words',
    'When no model answers, only a message with this few words can change or convert an existing file.',
  ),
  fileFallbackMaxCreateWords: int(
    'routing.fileFallbackMaxCreateWords',
    [30, 3, 200],
    'words',
    'When no model answers, only a message with this few words can create a new file.',
  ),
};
