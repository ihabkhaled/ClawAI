import { Module } from '@nestjs/common';
import { CurrentUser, Roles } from '@claw/shared-auth';
import { RequirePermissions } from '@claw/shared-entitlements';
import { TunableSettingsModule as SharedTunableSettingsModule } from '@claw/shared-settings-nest';
import { Permission, UserRole } from '@claw/shared-types';

import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import { IncidentMetricsModule } from '../metrics/incident-metrics.module';
import { IncidentMetricsService } from '../metrics/services/incident-metrics.service';
import {
  INCIDENT_METRICS_PREFIX,
  TUNABLE_SETTINGS_AUDIT_SERVICE_NAME,
  TUNABLE_SETTINGS_ROUTE_PREFIX,
} from './constants/tunable-settings.constants';
import { incidentSettingsRegistry } from './settings/incident.settings';
import { IncidentSettingsActorResolver } from './utilities/incident-settings-actor.resolver';
import { toSettingsHttpException } from './utilities/incident-settings-failure.utility';

/**
 * incident-service hosts the settings registry for its own keys (rule 76, ADR-295, ADR-300) through the shared
 * package. Other modules import THIS module and inject `CachedSettingsReader` by class to read a key;
 * they never read the table themselves. The shared module is re-exported (Nest re-exports modules, not the
 * providers of an imported module), and this wrapper is the only place it is registered: one instance, one seed,
 * one metrics section.
 */
@Module({
  imports: [
    SharedTunableSettingsModule.register({
      registry: incidentSettingsRegistry,
      imports: [IncidentMetricsModule],
      prisma: PrismaService,
      actorResolver: IncidentSettingsActorResolver,
      createException: toSettingsHttpException,
      metrics: { prefix: INCIDENT_METRICS_PREFIX, registrar: IncidentMetricsService },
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
