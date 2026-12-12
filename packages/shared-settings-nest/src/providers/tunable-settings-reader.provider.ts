import { Logger, type Provider } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { TUNABLE_SETTINGS_OPTIONS } from '../constants/tunable-settings-tokens.constants';
import { TunableSettingsRepository } from '../repositories/tunable-settings.repository';
import { TunableSettingsMetricsSink } from '../services/tunable-settings-metrics.sink';
import type { TunableSettingsModuleOptions } from '../types/tunable-settings-module.types';

const logger = new Logger('TunableSettingsReader');

/**
 * The one cached bulk reader of the process. Other modules inject `CachedSettingsReader` by class and call
 * `get(<registry>.settings.<name>)`: synchronous, served from memory, one query for the whole table every
 * 60 s (plus or minus 20 %), last good value kept when the database fails.
 */
export const tunableSettingsReaderProvider: Provider = {
  provide: CachedSettingsReader,
  inject: [TunableSettingsRepository, TunableSettingsMetricsSink, TUNABLE_SETTINGS_OPTIONS],
  useFactory: (
    repository: TunableSettingsRepository,
    metrics: TunableSettingsMetricsSink,
    options: TunableSettingsModuleOptions,
  ): CachedSettingsReader =>
    new CachedSettingsReader({
      load: () => repository.list(),
      registries: [options.registry],
      clock: { now: () => Date.now() },
      logger: {
        warn: (message) => logger.warn(message),
        error: (message) => logger.error(message),
      },
      metrics,
    }),
};
