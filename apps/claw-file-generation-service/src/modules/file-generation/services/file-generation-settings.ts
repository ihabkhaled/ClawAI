import {
  type AnySettingDefinition,
  type CachedSettingsReader,
  type SettingDefinition,
  type SettingsRegistry,
  type SettingType,
  type SettingValueByType,
} from '@claw/shared-settings';

import { FileGenerationKind } from '../../../generated/prisma';
import { documentTranslationSettings } from '../../document-translation';
import { FILE_GENERATION_SETTINGS } from '../constants/file-generation.settings';
import { type StoreLimits } from '../types/file-store.types';

/** The registry values of this service, read live. Without a reader (unit tests) the defaults serve. */
export class FileGenerationSettings {
  constructor(private readonly reader?: CachedSettingsReader) {}

  get<T extends SettingType>(definition: SettingDefinition<T>): SettingValueByType[T] {
    return this.reader === undefined ? definition.default : this.reader.get(definition);
  }

  /** Every value of one renderer's registry under its short names: the `Limits` type it takes. */
  valuesOf<TValues>(registry: Pick<SettingsRegistry, 'settings'>): TValues {
    return Object.fromEntries(
      Object.entries(registry.settings).map(
        ([name, definition]: [string, AnySettingDefinition]) => [
          name,
          this.get(definition as SettingDefinition),
        ],
      ),
    ) as TValues;
  }

  /** How long one job of this kind may take, from its claim until its file is saved. */
  jobLimitMs(kind: FileGenerationKind): number {
    return this.buildLimitMs(kind) + this.storeLimits().waitMs;
  }

  storeLimits(): StoreLimits {
    const { storeAttemptSeconds, storeWaitSeconds, storeRetrySeconds } = FILE_GENERATION_SETTINGS;
    return {
      attemptMs: this.get(storeAttemptSeconds) * 1000,
      waitMs: this.get(storeWaitSeconds) * 1000,
      retryMs: this.get(storeRetrySeconds) * 1000,
    };
  }

  /** The making alone. A translation waits on a model, so its own limit is added. */
  buildLimitMs(kind: FileGenerationKind): number {
    const base = this.get(FILE_GENERATION_SETTINGS.maxJobSeconds) * 1000;
    return kind === FileGenerationKind.TRANSLATION
      ? base + this.get(documentTranslationSettings.settings.timeoutMs)
      : base;
  }
}
