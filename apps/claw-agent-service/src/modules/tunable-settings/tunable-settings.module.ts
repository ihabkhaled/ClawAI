import { Module, UseGuards } from '@nestjs/common';
import { CurrentUser, Roles } from '@claw/shared-auth';
import { PermissionGuard, RequirePermissions } from '@claw/shared-entitlements';
import { TunableSettingsModule } from '@claw/shared-settings-nest';
import { Permission, UserRole } from '@claw/shared-types';

import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import { AGENT_METRICS_PREFIX } from '../metrics/constants/agent-metrics.constants';
import { MetricsModule } from '../metrics/metrics.module';
import { AgentMetricsService } from '../metrics/services/agent-metrics.service';
import { agentSettingsRegistry } from './settings/agent.settings';
import {
  TUNABLE_SETTINGS_AUDIT_SERVICE_NAME,
  TUNABLE_SETTINGS_ROUTE_PREFIX,
} from './constants/tunable-settings.constants';
import { AgentSettingsActorResolver } from './utilities/agent-settings-actor.resolver';
import { createSettingsException } from './utilities/create-settings-exception.utility';

/**
 * agent-service hosts the settings registry for its own keys (rule 76, ADR-295, ADR-300). Other
 * modules import this one and inject `CachedSettingsReader`.
 */
@Module({
  imports: [
    TunableSettingsModule.register({
      registry: agentSettingsRegistry,
      imports: [MetricsModule],
      prisma: PrismaService,
      actorResolver: AgentSettingsActorResolver,
      createException: createSettingsException,
      metrics: { prefix: AGENT_METRICS_PREFIX, registrar: AgentMetricsService },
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
export class AgentTunableSettingsModule {}
