import { type DynamicModule, Module, type Provider } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import {
  TUNABLE_SETTINGS_ACTOR_RESOLVER,
  TUNABLE_SETTINGS_AUDIT_PUBLISHER,
  TUNABLE_SETTINGS_METRICS_REGISTRAR,
  TUNABLE_SETTINGS_OPTIONS,
  TUNABLE_SETTINGS_PRISMA,
} from './constants/tunable-settings-tokens.constants';
import { createAdminTunableSettingsController } from './controllers/create-admin-tunable-settings-controller';
import { tunableSettingsReaderProvider } from './providers/tunable-settings-reader.provider';
import { TunableSettingsRepository } from './repositories/tunable-settings.repository';
import { TunableSettingsAuditService } from './services/tunable-settings-audit.service';
import { TunableSettingsMetricsExporter } from './services/tunable-settings-metrics.exporter';
import { TunableSettingsMetricsSink } from './services/tunable-settings-metrics.sink';
import { TunableSettingsRabbitAuditPublisher } from './services/tunable-settings-rabbit-audit.publisher';
import { TunableSettingsSeederService } from './services/tunable-settings-seeder.service';
import { TunableSettingsService } from './services/tunable-settings.service';
import type { TunableSettingsModuleOptions } from './types/tunable-settings-module.types';
import { assertTunableSettingsOptions } from './utilities/tunable-settings-options.utility';

/**
 * The admin-tunable settings registry of one service (rule 76, ADR-295, ADR-300). A service registers it once
 * with its own registry, Prisma client, actor resolver, exception, metrics class and route prefix; other
 * modules of the service import it and inject `CachedSettingsReader` to read a key, and never read the table
 * themselves. It adds the boot seed, the cached reader, the audited admin API, the metrics section and
 * nothing else: no process, no port, no call to another service.
 */
@Module({})
export class TunableSettingsModule {
  static register(options: TunableSettingsModuleOptions): DynamicModule {
    assertTunableSettingsOptions(options);
    const providers: Provider[] = [
      { provide: TUNABLE_SETTINGS_OPTIONS, useValue: options },
      { provide: TUNABLE_SETTINGS_PRISMA, useExisting: options.prisma },
      { provide: TUNABLE_SETTINGS_METRICS_REGISTRAR, useExisting: options.metrics.registrar },
      { provide: TUNABLE_SETTINGS_ACTOR_RESOLVER, useClass: options.actorResolver },
      {
        provide: TUNABLE_SETTINGS_AUDIT_PUBLISHER,
        useClass: options.audit.publisher ?? TunableSettingsRabbitAuditPublisher,
      },
      TunableSettingsRepository,
      TunableSettingsMetricsSink,
      TunableSettingsMetricsExporter,
      tunableSettingsReaderProvider,
      TunableSettingsSeederService,
      TunableSettingsAuditService,
      TunableSettingsService,
    ];
    return {
      module: TunableSettingsModule,
      imports: [...(options.imports ?? [])],
      controllers: [createAdminTunableSettingsController(options.controller)],
      providers,
      exports: [CachedSettingsReader],
    };
  }
}
