import { Module } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { PaymentMetricsModule } from '../metrics/payment-metrics.module';
import { AdminTunableSettingsController } from './controllers/admin-tunable-settings.controller';
import { tunableSettingsReaderProvider } from './providers/tunable-settings-reader.provider';
import { TunableSettingsRepository } from './repositories/tunable-settings.repository';
import { TunableSettingsAuditService } from './services/tunable-settings-audit.service';
import { TunableSettingsMetricsExporter } from './services/tunable-settings-metrics.exporter';
import { TunableSettingsMetricsSink } from './services/tunable-settings-metrics.sink';
import { TunableSettingsSeederService } from './services/tunable-settings-seeder.service';
import { TunableSettingsService } from './services/tunable-settings.service';

/**
 * payment-service hosts the settings registry for its own keys (rule 76, ADR-295, ADR-297). Other payment
 * modules import this module and inject `CachedSettingsReader` to read a key; they never read the table
 * themselves.
 */
@Module({
  imports: [PaymentMetricsModule],
  controllers: [AdminTunableSettingsController],
  providers: [
    TunableSettingsRepository,
    TunableSettingsMetricsSink,
    TunableSettingsMetricsExporter,
    tunableSettingsReaderProvider,
    TunableSettingsSeederService,
    TunableSettingsAuditService,
    TunableSettingsService,
  ],
  exports: [CachedSettingsReader],
})
export class TunableSettingsModule {}
