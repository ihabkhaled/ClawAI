import { Module } from '@nestjs/common';
import { RequirePermissions } from '@claw/shared-entitlements';
import { TunableSettingsModule as SharedTunableSettingsModule } from '@claw/shared-settings-nest';
import { Permission } from '@claw/shared-types';

import { CurrentUser } from '../../app/decorators/current-user.decorator';
import { Roles } from '../../app/decorators/roles.decorator';
import { UserRole } from '../../common/enums';
import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import { ConnectorMetricsModule } from '../metrics/connector-metrics.module';
import { ConnectorMetricsService } from '../metrics/services/connector-metrics.service';
import {
  CONNECTOR_METRICS_PREFIX,
  TUNABLE_SETTINGS_AUDIT_SERVICE_NAME,
  TUNABLE_SETTINGS_ROUTE_PREFIX,
} from './constants/tunable-settings.constants';
import { connectorSettingsRegistry } from './settings/connector.settings';
import { ConnectorSettingsActorResolver } from './utilities/connector-settings-actor.resolver';
import { toSettingsHttpException } from './utilities/settings-exception.utility';

/**
 * connector-service's settings registry (rule 76, ADR-300). Other modules import THIS module and
 * inject `CachedSettingsReader`; it is the only place the shared module is registered.
 */
@Module({
  imports: [
    SharedTunableSettingsModule.register({
      registry: connectorSettingsRegistry,
      imports: [ConnectorMetricsModule],
      prisma: PrismaService,
      actorResolver: ConnectorSettingsActorResolver,
      createException: toSettingsHttpException,
      metrics: { prefix: CONNECTOR_METRICS_PREFIX, registrar: ConnectorMetricsService },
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
