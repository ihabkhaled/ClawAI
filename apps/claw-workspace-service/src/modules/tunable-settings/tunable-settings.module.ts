import { Module } from '@nestjs/common';
import { CurrentUser, Roles } from '@claw/shared-auth';
import { RequirePermissions } from '@claw/shared-entitlements';
import { TunableSettingsModule } from '@claw/shared-settings-nest';
import { Permission, UserRole } from '@claw/shared-types';

import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import { deliverySettingsRegistry } from './settings/delivery.settings';
import { WORKSPACE_METRICS_PREFIX } from '../metrics/constants/workspace-metrics.constants';
import { MetricsModule } from '../metrics/metrics.module';
import { WorkspaceMetricsService } from '../metrics/services/workspace-metrics.service';
import {
  TUNABLE_SETTINGS_AUDIT_SERVICE_NAME,
  TUNABLE_SETTINGS_ROUTE_PREFIX,
} from './constants/tunable-settings.constants';
import { createSettingsException } from './utilities/create-settings-exception.utility';
import { WorkspaceSettingsActorResolver } from './utilities/workspace-settings-actor.resolver';

/**
 * workspace-service hosts the settings registry for its own keys (rule 76, ADR-295, ADR-300), today
 * only `delivery.*`. One wrapper means one seed, one reader and one metrics section: other modules
 * import this one and inject `CachedSettingsReader`. `PermissionGuard` is a global guard here.
 */
@Module({
  imports: [
    TunableSettingsModule.register({
      registry: deliverySettingsRegistry,
      imports: [MetricsModule],
      prisma: PrismaService,
      actorResolver: WorkspaceSettingsActorResolver,
      createException: createSettingsException,
      metrics: { prefix: WORKSPACE_METRICS_PREFIX, registrar: WorkspaceMetricsService },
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
  exports: [TunableSettingsModule],
})
export class WorkspaceTunableSettingsModule {}
