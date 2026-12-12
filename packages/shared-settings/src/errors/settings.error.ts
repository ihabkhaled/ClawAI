import type { SettingErrorCode } from '../enums/setting-error-code.enum';

/** Thrown for programmer errors (a bad definition, an unknown key) and for a key that cannot be served. */
export class SettingsError extends Error {
  readonly code: SettingErrorCode;
  readonly key: string | null;

  constructor(code: SettingErrorCode, message: string, key: string | null = null) {
    super(message);
    this.name = 'SettingsError';
    this.code = code;
    this.key = key;
  }
}
