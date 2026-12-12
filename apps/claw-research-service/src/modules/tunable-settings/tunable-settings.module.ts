import { Module } from '@nestjs/common';
import { CurrentUser, Roles } from '@claw/shared-auth';
import { RequirePermissions } from '@claw/shared-entitlements';
import { TunableSettingsModule as SharedTunableSettingsModule } from '@claw/shared-settings-nest';
import { Permission, UserRole } from '@claw/shared-types';

import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import { MetricsModule } from '../metrics/metrics.module';
import { ResearchMetricsService } from '../metrics/services/research-metrics.service';
import {
  TUNABLE_SETTINGS_AUDIT_SERVICE_NAME,
  TUNABLE_SETTINGS_METRICS_PREFIX,
  TUNABLE_SETTINGS_ROUTE_PREFIX,
} from './constants/tunable-settings.constants';
import { researchSettingsRegistry } from './settings/research.settings';
import { createSettingsException } from './utilities/create-settings-exception.utility';
import { ResearchSettingsActorResolver } from './utilities/research-settings-actor.resolver';

/**
 * research-service hosts the settings registry for its own keys (rule 76, ADR-295, ADR-300). It is the shared
 * package registered once: this wrapper is the single instance, so there is one seed, one reader and one metrics
 * section. Other modules import THIS module and inject `CachedSettingsReader` to read a key; they never read the
 * table themselves.
 */
@Module({
  imports: [
    SharedTunableSettingsModule.register({
      registry: researchSettingsRegistry,
      imports: [MetricsModule],
      prisma: PrismaService,
      actorResolver: ResearchSettingsActorResolver,
      createException: createSettingsException,
      metrics: { prefix: TUNABLE_SETTINGS_METRICS_PREFIX, registrar: ResearchMetricsService },
      audit: { serviceName: TUNABLE_SETTINGS_AUDIT_SERVICE_NAME },
      controller: {
        routePrefix: TUNABLE_SETTINGS_ROUTE_PREFIX,
        classDecorators: [Roles(UserRole.ADMIN)],
        readDecorators: [RequirePermissions(Permission.ADMIN_SYSTEM_VIEW)],
        writeDecorators: [RequirePermissions(Permission.ADMIN_SETTINGS_MANAGE)],
        currentUser: () => CurrentUser(),
      },
    }),
  ],
  exports: [SharedTunableSettingsModule],
})
export class TunableSettingsModule {}
