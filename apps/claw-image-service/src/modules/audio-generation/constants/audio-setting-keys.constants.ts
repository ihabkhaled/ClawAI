/**
 * The speech and music keys of the `media` registry (rule 76). Callers import a key from here,
 * never type one. The registry entries live in `settings/audio.settings.ts`; each default is the
 * constant in `audio-setting-defaults.constants.ts`, so a read that fails serves the same number.
 */
export const AUDIO_SETTING_KEYS = {
  speechVoice1Model: 'media.speech.voice1Model',
  speechVoice2Model: 'media.speech.voice2Model',
  speechVoice3Model: 'media.speech.voice3Model',
  speechVoice4Model: 'media.speech.voice4Model',
  speechChunkLetters: 'media.speech.chunkLetters',
  speechStyleMaxLetters: 'media.speech.styleMaxLetters',
  speechTimeoutSeconds: 'media.speech.timeoutSeconds',
  musicFirstModel: 'media.music.firstModel',
  musicBackupModel: 'media.music.backupModel',
  musicMaxLetters: 'media.music.maxLetters',
  musicStyleMaxLetters: 'media.music.styleMaxLetters',
  musicTimeoutSeconds: 'media.music.timeoutSeconds',
} as const;

export type AudioSettingKey = (typeof AUDIO_SETTING_KEYS)[keyof typeof AUDIO_SETTING_KEYS];

/** The four speech slots, best voice first. */
export const AUDIO_SPEECH_VOICE_SLOT_KEYS: readonly AudioSettingKey[] = [
  AUDIO_SETTING_KEYS.speechVoice1Model,
  AUDIO_SETTING_KEYS.speechVoice2Model,
  AUDIO_SETTING_KEYS.speechVoice3Model,
  AUDIO_SETTING_KEYS.speechVoice4Model,
];
