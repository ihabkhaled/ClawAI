import { Module, UseGuards } from '@nestjs/common';
import { PermissionGuard, RequirePermissions } from '@claw/shared-entitlements';
import { TunableSettingsModule } from '@claw/shared-settings-nest';
import { Permission } from '@claw/shared-types';

import { CurrentUser } from '../../app/decorators/current-user.decorator';
import { Roles } from '../../app/decorators/roles.decorator';
import { UserRole } from '../../common/enums';
import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import { FILE_GENERATION_METRICS_PREFIX } from '../metrics/constants/file-generation-metrics.constants';
import { MetricsModule } from '../metrics/metrics.module';
import { FileGenerationMetricsService } from '../metrics/services/file-generation-metrics.service';
import {
  TUNABLE_SETTINGS_AUDIT_SERVICE_NAME,
  TUNABLE_SETTINGS_ROUTE_PREFIX,
} from './constants/tunable-settings.constants';
import { fileGenerationHostRegistry } from './settings/file-generation-host.settings';
import { FileGenerationSettingsActorResolver } from './utilities/file-generation-settings-actor.resolver';
import { toSettingsException } from './utilities/settings-exception.utility';

/**
 * This service hosts the settings registry of its own keys (rule 76, ADR-295, ADR-300) through the
 * shared module, registered once. Other modules import this one and inject `CachedSettingsReader`.
 */
@Module({
  imports: [
    TunableSettingsModule.register({
      registry: fileGenerationHostRegistry,
      imports: [MetricsModule],
      prisma: PrismaService,
      actorResolver: FileGenerationSettingsActorResolver,
      createException: toSettingsException,
      metrics: { prefix: FILE_GENERATION_METRICS_PREFIX, registrar: FileGenerationMetricsService },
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
export class FileGenerationTunableSettingsModule {}
