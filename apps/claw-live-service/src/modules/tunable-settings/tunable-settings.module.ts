import { Module, UseGuards } from '@nestjs/common';
import { CurrentUser, Roles } from '@claw/shared-auth';
import { PermissionGuard, RequirePermissions } from '@claw/shared-entitlements';
import { TunableSettingsModule } from '@claw/shared-settings-nest';
import { combineRegistries } from '@claw/shared-settings';
import { Permission, UserRole } from '@claw/shared-types';

import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import { LIVE_METRICS_PREFIX } from '../metrics/constants/live-metrics.constants';
import { MetricsModule } from '../metrics/metrics.module';
import { LiveMetricsService } from '../metrics/services/live-metrics.service';
import { highlightCostSettings } from './settings/highlight-cost.settings';
import { platformMediaSettings } from './settings/platform-media.settings';
import {
  TUNABLE_SETTINGS_AUDIT_SERVICE_NAME,
  TUNABLE_SETTINGS_ROUTE_PREFIX,
} from './constants/tunable-settings.constants';
import { createSettingsException } from './utilities/create-settings-exception.utility';
import { LiveSettingsActorResolver } from './utilities/live-settings-actor.resolver';

/**
 * live-service hosts the settings registry for its own keys (rule 76, ADR-295, ADR-300):
 * `platform-media.*` and `highlight-cost.*`, served on the platform-media route. One wrapper means one seed, one reader and one metrics section: other modules
 * import this one and inject `CachedSettingsReader`. API role only: the highlight worker has neither
 * the module nor a grant on the two tables.
 */
@Module({
  imports: [
    TunableSettingsModule.register({
      registry: combineRegistries(platformMediaSettings, highlightCostSettings),
      imports: [MetricsModule],
      prisma: PrismaService,
      actorResolver: LiveSettingsActorResolver,
      createException: createSettingsException,
      metrics: { prefix: LIVE_METRICS_PREFIX, registrar: LiveMetricsService },
      audit: { serviceName: TUNABLE_SETTINGS_AUDIT_SERVICE_NAME },
      controller: {
        routePrefix: TUNABLE_SETTINGS_ROUTE_PREFIX,
        // This service registers no global PermissionGuard, so the controller brings it.
        classDecorators: [Roles(UserRole.ADMIN), UseGuards(PermissionGuard)],
        readDecorators: [RequirePermissions(Permission.ADMIN_SYSTEM_VIEW)],
        writeDecorators: [RequirePermissions(Permission.ADMIN_SETTINGS_MANAGE)],
        currentUser: () => CurrentUser(),
      },
    }),
  ],
  exports: [TunableSettingsModule],
})
export class LiveTunableSettingsModule {}
