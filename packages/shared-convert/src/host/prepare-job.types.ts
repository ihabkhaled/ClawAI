import type { SettingDefinition, SettingType, SettingValueByType } from '@claw/shared-settings';
import type { FileErrorCode, FileErrorParams } from '@claw/shared-types';

import type { JobHeader } from '../protocol/protocol.types';

/** `CachedSettingsReader` satisfies it. */
export type SettingsSource = {
  get<T extends SettingType>(definition: SettingDefinition<T>): SettingValueByType[T];
};

/** What the caller decides; limits, queue and engine settings are read from the registry. */
export type JobRequest = Pick<
  JobHeader,
  'engine' | 'inputs' | 'locale' | 'ops' | 'outputFormat' | 'secrets'
>;

export type PreparedJob =
  | { ok: true; header: JobHeader }
  | { ok: false; errorCode: FileErrorCode; errorParams?: FileErrorParams };
