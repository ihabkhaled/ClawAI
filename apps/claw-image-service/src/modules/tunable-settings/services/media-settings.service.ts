import { Injectable } from '@nestjs/common';
import { CachedSettingsReader, type SettingValue } from '@claw/shared-settings';

import type { MediaSettingKey } from '../types/media-settings.types';

/**
 * The one door the media code reads its numbers and switches through (rule 76). A value the table
 * cannot give is the registry default, which is bounded, never "no limit".
 */
@Injectable()
export class MediaSettingsService {
  constructor(private readonly reader: CachedSettingsReader) {}

  readMediaSetting(key: MediaSettingKey): SettingValue {
    return this.reader.get(key);
  }

  readMediaNumber(key: MediaSettingKey): number {
    const value = this.reader.get(key);
    if (typeof value !== 'number') {
      throw new TypeError(`Media setting ${key} is not a number`);
    }
    return value;
  }

  readMediaFlag(key: MediaSettingKey): boolean {
    const value = this.reader.get(key);
    if (typeof value !== 'boolean') {
      throw new TypeError(`Media setting ${key} is not a switch`);
    }
    return value;
  }

  readMediaText(key: MediaSettingKey): string {
    const value = this.reader.get(key);
    if (typeof value !== 'string') {
      throw new TypeError(`Media setting ${key} is not text`);
    }
    return value;
  }
}
