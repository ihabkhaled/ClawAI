import { Module } from '@nestjs/common';
import { RequirePermissions } from '@claw/shared-entitlements';
import { TunableSettingsModule } from '@claw/shared-settings-nest';
import { Permission } from '@claw/shared-types';

import { CurrentUser } from '../../app/decorators/current-user.decorator';
import { Roles } from '../../app/decorators/roles.decorator';
import { UserRole } from '../../common/enums';
import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import { FileMediaMetricsService } from '../metrics/services/file-media-metrics.service';
import { MetricsModule } from '../metrics/metrics.module';
import {
  TUNABLE_SETTINGS_AUDIT_SERVICE_NAME,
  TUNABLE_SETTINGS_METRICS_PREFIX,
  TUNABLE_SETTINGS_ROUTE_PREFIX,
} from './constants/tunable-settings.constants';
import { hostedSettingsRegistry } from './settings/hosted.settings';
import { FileSettingsActorResolver } from './utilities/file-settings-actor.resolver';
import { toSettingsException } from './utilities/settings-exception.utility';

/**
 * file-service hosts the settings registry for its own keys (rule 76, ADR-295, ADR-300) through the shared
 * `TunableSettingsModule`. One wrapper means one reader, one seed and one metrics section: other modules import
 * this one and inject `CachedSettingsReader` by class; they never read the table themselves. The admin API
 * lives under `/api/v1/files/admin/tunable-settings`, inside the already-proxied `/api/v1/files` prefix.
 */
@Module({
  imports: [
    TunableSettingsModule.register({
      registry: hostedSettingsRegistry,
      imports: [MetricsModule],
      prisma: PrismaService,
      actorResolver: FileSettingsActorResolver,
      createException: toSettingsException,
      metrics: { prefix: TUNABLE_SETTINGS_METRICS_PREFIX, registrar: FileMediaMetricsService },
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
export class FileTunableSettingsModule {}
