import { Inject, Injectable, Logger, Optional } from '@nestjs/common';

import { AudioKind } from '../../../generated/prisma';
import { MEDIA_SETTING_KEYS } from '../../tunable-settings/constants/media-setting-keys.constants';
import { MediaSettingsService } from '../../tunable-settings/services/media-settings.service';
import type { MediaSettingKey } from '../../tunable-settings/types/media-settings.types';
import {
  AUDIO_MUSIC_MAX_CHARACTERS_DEFAULT,
  AUDIO_REQUEST_TIMEOUT_MS,
  AUDIO_SPEECH_MAX_CHARACTERS_DEFAULT,
} from '../constants/audio-generation.constants';
import {
  AUDIO_SETTING_KEYS,
  AUDIO_SPEECH_VOICE_SLOT_KEYS,
} from '../constants/audio-setting-keys.constants';
import {
  AUDIO_MS_PER_SECOND,
  AUDIO_MUSIC_BACKUP_MODEL_DEFAULT,
  AUDIO_MUSIC_FIRST_MODEL_DEFAULT,
  AUDIO_MUSIC_TIMEOUT_SECONDS_DEFAULT,
  AUDIO_SPEECH_CHUNK_LETTERS_DEFAULT,
  AUDIO_SPEECH_VOICE_DEFAULT_MODELS,
  AUDIO_STYLE_MAX_LETTERS_DEFAULT,
} from '../constants/audio-setting-defaults.constants';
import type { AudioSpeechChainEntry } from '../types/audio-speech-chain.types';
import { speechChainOfModels } from '../utilities/audio-speech-chain.utility';

/**
 * The speech and music numbers and lists, read from the `media` registry (rule 76) through
 * `readMediaSetting`. A value the registry cannot give is the seeded default of the same key, so
 * a missing table never means "no limit" and never means "no voice". Every read is on demand: a
 * change an admin saves reaches the next request.
 */
@Injectable()
export class AudioSettingsService {
  private readonly logger = new Logger(AudioSettingsService.name);

  constructor(
    @Optional() @Inject(MediaSettingsService) private readonly media?: MediaSettingsService,
  ) {}

  /** The speech voices in the order they are tried; the seeded order if the slots give none. */
  speechChain(): AudioSpeechChainEntry[] {
    const models = AUDIO_SPEECH_VOICE_SLOT_KEYS.map((key, index) =>
      this.text(key, AUDIO_SPEECH_VOICE_DEFAULT_MODELS.at(index) ?? ''),
    );
    const chain = speechChainOfModels(models);
    return chain.length > 0 ? chain : speechChainOfModels(AUDIO_SPEECH_VOICE_DEFAULT_MODELS);
  }

  speechChunkLetters(): number {
    return this.number(AUDIO_SETTING_KEYS.speechChunkLetters, AUDIO_SPEECH_CHUNK_LETTERS_DEFAULT);
  }

  speechMaxLetters(): number {
    return this.number(MEDIA_SETTING_KEYS.speechMaxLetters, AUDIO_SPEECH_MAX_CHARACTERS_DEFAULT);
  }

  musicMaxLetters(): number {
    return this.number(AUDIO_SETTING_KEYS.musicMaxLetters, AUDIO_MUSIC_MAX_CHARACTERS_DEFAULT);
  }

  styleMaxLetters(kind: AudioKind): number {
    return this.number(
      kind === AudioKind.MUSIC
        ? AUDIO_SETTING_KEYS.musicStyleMaxLetters
        : AUDIO_SETTING_KEYS.speechStyleMaxLetters,
      AUDIO_STYLE_MAX_LETTERS_DEFAULT,
    );
  }

  maxLetters(kind: AudioKind): number {
    return kind === AudioKind.MUSIC ? this.musicMaxLetters() : this.speechMaxLetters();
  }

  /** How long one vendor call may take, in milliseconds. */
  timeoutMs(kind: AudioKind): number {
    const seconds =
      kind === AudioKind.MUSIC
        ? this.number(AUDIO_SETTING_KEYS.musicTimeoutSeconds, AUDIO_MUSIC_TIMEOUT_SECONDS_DEFAULT)
        : this.number(
            AUDIO_SETTING_KEYS.speechTimeoutSeconds,
            AUDIO_REQUEST_TIMEOUT_MS / AUDIO_MS_PER_SECOND,
          );
    return seconds * AUDIO_MS_PER_SECOND;
  }

  musicFirstModel(): string {
    return this.text(AUDIO_SETTING_KEYS.musicFirstModel, AUDIO_MUSIC_FIRST_MODEL_DEFAULT);
  }

  musicBackupModel(): string {
    return this.text(AUDIO_SETTING_KEYS.musicBackupModel, AUDIO_MUSIC_BACKUP_MODEL_DEFAULT);
  }

  /** The master switch and the kind's own switch; both default on. */
  isEnabled(kind: AudioKind): boolean {
    return (
      this.flag(MEDIA_SETTING_KEYS.enabled) &&
      this.flag(
        kind === AudioKind.MUSIC
          ? MEDIA_SETTING_KEYS.musicEnabled
          : MEDIA_SETTING_KEYS.speechEnabled,
      )
    );
  }

  private number(key: MediaSettingKey, fallback: number): number {
    const value = this.read(key);
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  }

  private text(key: MediaSettingKey, fallback: string): string {
    const value = this.read(key);
    return typeof value === 'string' && value.trim().length > 0 ? value.trim() : fallback;
  }

  private flag(key: MediaSettingKey): boolean {
    const value = this.read(key);
    return typeof value === 'boolean' ? value : true;
  }

  private read(key: MediaSettingKey): unknown {
    if (this.media === undefined) {
      return undefined;
    }
    try {
      return this.media.readMediaSetting(key);
    } catch {
      this.logger.warn(`read: media setting ${key} unreadable, the seeded default serves`);
      return undefined;
    }
  }
}
