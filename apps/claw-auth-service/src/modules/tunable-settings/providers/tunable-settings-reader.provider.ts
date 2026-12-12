import { Logger, type Provider } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { TunableSettingsRepository } from '../repositories/tunable-settings.repository';
import { TunableSettingsMetricsSink } from '../services/tunable-settings-metrics.sink';
import { authSettingsRegistry } from '../settings/auth.settings';

const logger = new Logger('TunableSettingsReader');

/**
 * The one cached bulk reader of this process. Other auth modules inject `CachedSettingsReader` by class and
 * call `get(authSettingsRegistry.settings.<name>)`: synchronous, served from memory, one query for the whole
 * table every 60 s (plus or minus 20 %), last good value kept when the database fails.
 */
export const tunableSettingsReaderProvider: Provider = {
  provide: CachedSettingsReader,
  inject: [TunableSettingsRepository, TunableSettingsMetricsSink],
  useFactory: (
    repository: TunableSettingsRepository,
    metrics: TunableSettingsMetricsSink,
  ): CachedSettingsReader =>
    new CachedSettingsReader({
      load: () => repository.list(),
      registries: [authSettingsRegistry],
      clock: { now: () => Date.now() },
      logger: {
        warn: (message) => logger.warn(message),
        error: (message) => logger.error(message),
      },
      metrics,
    }),
};
