import {
  defineSetting,
  SettingAppliesAt,
  SettingDanger,
  type SettingDefinition,
  SettingFailMode,
  SettingType,
} from '@claw/shared-settings';

import { MEDIA_SETTINGS_GROUP } from '../../tunable-settings/constants/tunable-settings.constants';
import { AUDIO_SETTING_KEYS as KEY } from '../constants/audio-setting-keys.constants';
import {
  AUDIO_MUSIC_BACKUP_MODEL_DEFAULT,
  AUDIO_MUSIC_FIRST_MODEL_DEFAULT,
  AUDIO_MUSIC_MAX_LETTERS_DEFAULT,
  AUDIO_MUSIC_MAX_LETTERS_MAX,
  AUDIO_MUSIC_MAX_LETTERS_MIN,
  AUDIO_MUSIC_MODEL_ROLE,
  AUDIO_MUSIC_TIMEOUT_SECONDS_DEFAULT,
  AUDIO_SPEECH_CHUNK_LETTERS_DEFAULT,
  AUDIO_SPEECH_CHUNK_LETTERS_MAX,
  AUDIO_SPEECH_CHUNK_LETTERS_MIN,
  AUDIO_SPEECH_MODEL_ROLE,
  AUDIO_SPEECH_TIMEOUT_SECONDS_DEFAULT,
  AUDIO_SPEECH_VOICE_DEFAULT_MODELS,
  AUDIO_STYLE_MAX_LETTERS_DEFAULT,
  AUDIO_STYLE_MAX_LETTERS_MAX,
  AUDIO_STYLE_MAX_LETTERS_MIN,
  AUDIO_TIMEOUT_SECONDS_MAX,
  AUDIO_TIMEOUT_SECONDS_MIN,
} from '../constants/audio-setting-defaults.constants';

const GROUP = MEDIA_SETTINGS_GROUP.audio;

function voiceSlot(
  key: string,
  slot: number,
  fallback: string,
): SettingDefinition<SettingType.ModelId> {
  return defineSetting({
    key,
    type: SettingType.ModelId,
    modelRole: AUDIO_SPEECH_MODEL_ROLE,
    default: fallback,
    unit: 'model',
    group: GROUP,
    description: `Speech voice number ${String(slot)} of the list that is tried in order: the first one that answers speaks, the others stay unused. The best voice goes first and Google last. An entry with no connector, no price row or an unknown model is skipped, never served free.`,
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  });
}

function letters(
  key: string,
  description: string,
  limits: { default: number; min: number; max: number },
): SettingDefinition<SettingType.Int> {
  return defineSetting({
    key,
    type: SettingType.Int,
    unit: 'letters',
    group: GROUP,
    description,
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
    ...limits,
  });
}

function timeout(
  key: string,
  description: string,
  fallback: number,
): SettingDefinition<SettingType.Int> {
  return defineSetting({
    key,
    type: SettingType.Int,
    unit: 'seconds',
    group: GROUP,
    description,
    default: fallback,
    min: AUDIO_TIMEOUT_SECONDS_MIN,
    max: AUDIO_TIMEOUT_SECONDS_MAX,
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  });
}

/**
 * The speech and music settings of the `media` registry (rule 76). `media.settings.ts` spreads
 * this into the registry; the audio module reads them through `AudioSettingsService`.
 */
export const audioSettingDefinitions = {
  speechVoice1Model: voiceSlot(
    KEY.speechVoice1Model,
    1,
    AUDIO_SPEECH_VOICE_DEFAULT_MODELS[0] ?? 'grok-tts',
  ),
  speechVoice2Model: voiceSlot(
    KEY.speechVoice2Model,
    2,
    AUDIO_SPEECH_VOICE_DEFAULT_MODELS[1] ?? 'elevenlabs/eleven-v4-turbo',
  ),
  speechVoice3Model: voiceSlot(
    KEY.speechVoice3Model,
    3,
    AUDIO_SPEECH_VOICE_DEFAULT_MODELS[2] ?? 'gemini-3.8-flash-tts',
  ),
  speechVoice4Model: voiceSlot(
    KEY.speechVoice4Model,
    4,
    AUDIO_SPEECH_VOICE_DEFAULT_MODELS[3] ?? 'gemini-3.8-flash-lite-tts',
  ),
  speechChunkLetters: letters(
    KEY.speechChunkLetters,
    'Longest text one speech call carries. Longer text is cut at sentence ends, spoken piece by piece and joined into one file.',
    {
      default: AUDIO_SPEECH_CHUNK_LETTERS_DEFAULT,
      min: AUDIO_SPEECH_CHUNK_LETTERS_MIN,
      max: AUDIO_SPEECH_CHUNK_LETTERS_MAX,
    },
  ),
  speechStyleMaxLetters: letters(
    KEY.speechStyleMaxLetters,
    'Longest delivery direction (for example "calm and warm") a speech request may carry.',
    {
      default: AUDIO_STYLE_MAX_LETTERS_DEFAULT,
      min: AUDIO_STYLE_MAX_LETTERS_MIN,
      max: AUDIO_STYLE_MAX_LETTERS_MAX,
    },
  ),
  speechTimeoutSeconds: timeout(
    KEY.speechTimeoutSeconds,
    'How long one speech vendor call may take before the next voice of the list is tried.',
    AUDIO_SPEECH_TIMEOUT_SECONDS_DEFAULT,
  ),
  musicFirstModel: defineSetting({
    key: KEY.musicFirstModel,
    type: SettingType.ModelId,
    modelRole: AUDIO_MUSIC_MODEL_ROLE,
    default: AUDIO_MUSIC_FIRST_MODEL_DEFAULT,
    unit: 'model',
    group: GROUP,
    description:
      'The music model a request uses when the user names none. Never one that has no price row.',
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  musicBackupModel: defineSetting({
    key: KEY.musicBackupModel,
    type: SettingType.ModelId,
    modelRole: AUDIO_MUSIC_MODEL_ROLE,
    default: AUDIO_MUSIC_BACKUP_MODEL_DEFAULT,
    unit: 'model',
    group: GROUP,
    description:
      'The music model tried when the first one is down, over quota or too slow. It has its own hold and its own price; a refused brief never goes to it.',
    appliesAt: SettingAppliesAt.NextRun,
    danger: SettingDanger.Caution,
    failMode: SettingFailMode.Default,
  }),
  musicMaxLetters: letters(
    KEY.musicMaxLetters,
    'Longest music brief (style, mood, lyrics) a request may carry.',
    {
      default: AUDIO_MUSIC_MAX_LETTERS_DEFAULT,
      min: AUDIO_MUSIC_MAX_LETTERS_MIN,
      max: AUDIO_MUSIC_MAX_LETTERS_MAX,
    },
  ),
  musicStyleMaxLetters: letters(
    KEY.musicStyleMaxLetters,
    'Longest style description a music request may carry.',
    {
      default: AUDIO_STYLE_MAX_LETTERS_DEFAULT,
      min: AUDIO_STYLE_MAX_LETTERS_MIN,
      max: AUDIO_STYLE_MAX_LETTERS_MAX,
    },
  ),
  musicTimeoutSeconds: timeout(
    KEY.musicTimeoutSeconds,
    'How long one music vendor call may take before the backup model is tried.',
    AUDIO_MUSIC_TIMEOUT_SECONDS_DEFAULT,
  ),
};
