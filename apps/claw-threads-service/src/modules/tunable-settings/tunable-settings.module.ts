import { Module } from '@nestjs/common';
import { CurrentUser, Roles } from '@claw/shared-auth';
import { RequirePermissions } from '@claw/shared-entitlements';
import { TunableSettingsModule as SharedTunableSettingsModule } from '@claw/shared-settings-nest';
import { Permission, UserRole } from '@claw/shared-types';

import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import { ThreadsMetricsModule } from '../metrics/threads-metrics.module';
import { ThreadsMetricsService } from '../metrics/services/threads-metrics.service';
import {
  THREADS_METRICS_PREFIX,
  TUNABLE_SETTINGS_AUDIT_SERVICE_NAME,
  TUNABLE_SETTINGS_ROUTE_PREFIX,
} from './constants/tunable-settings.constants';
import { threadsSettingsRegistry } from './settings/threads.settings';
import { ThreadsSettingsActorResolver } from './utilities/threads-settings-actor.resolver';
import { toSettingsHttpException } from './utilities/threads-settings-failure.utility';

/**
 * threads-service hosts the settings registry for its own keys (rule 76, ADR-295, ADR-300) through the shared
 * package. Other threads modules import THIS module and inject `CachedSettingsReader` by class to read a key;
 * they never read the table themselves. The shared module is re-exported (Nest re-exports modules, not the
 * providers of an imported module), and this wrapper is the only place it is registered: one instance, one seed,
 * one metrics section.
 */
@Module({
  imports: [
    SharedTunableSettingsModule.register({
      registry: threadsSettingsRegistry,
      imports: [ThreadsMetricsModule],
      prisma: PrismaService,
      actorResolver: ThreadsSettingsActorResolver,
      createException: toSettingsHttpException,
      metrics: { prefix: THREADS_METRICS_PREFIX, registrar: ThreadsMetricsService },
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
