import { Module, UseGuards } from '@nestjs/common';
import { CurrentUser } from '@claw/shared-auth';
import { PermissionGuard, RequirePermissions } from '@claw/shared-entitlements';
import { TunableSettingsModule } from '@claw/shared-settings-nest';
import { Permission } from '@claw/shared-types';

import { Roles } from '../../app/decorators/roles.decorator';
import { UserRole } from '../../common/enums';
import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import { MetricsModule } from '../metrics/metrics.module';
import { ImageMediaMetricsService } from '../metrics/services/image-media-metrics.service';
import {
  IMAGE_SETTINGS_METRICS_PREFIX,
  TUNABLE_SETTINGS_AUDIT_SERVICE_NAME,
  TUNABLE_SETTINGS_ROUTE_PREFIX,
} from './constants/tunable-settings.constants';
import { mediaSettings } from './settings/media.settings';
import { MediaSettingsService } from './services/media-settings.service';
import { createSettingsException } from './utilities/create-settings-exception.utility';
import { ImageSettingsActorResolver } from './utilities/image-settings-actor.resolver';

/**
 * image-service hosts the `media` settings registry (rule 76, ADR-295, ADR-300). One wrapper means
 * one seed, one reader and one metrics section: other modules import this one and inject
 * `MediaSettingsService`. A worker without a database gets the numbers with each job.
 */
@Module({
  imports: [
    TunableSettingsModule.register({
      registry: mediaSettings,
      imports: [MetricsModule],
      prisma: PrismaService,
      actorResolver: ImageSettingsActorResolver,
      createException: createSettingsException,
      metrics: { prefix: IMAGE_SETTINGS_METRICS_PREFIX, registrar: ImageMediaMetricsService },
      audit: { serviceName: TUNABLE_SETTINGS_AUDIT_SERVICE_NAME },
      controller: {
        routePrefix: TUNABLE_SETTINGS_ROUTE_PREFIX,
        // The global RolesGuard checks the role only, so the controller brings the permission guard.
        classDecorators: [Roles(UserRole.ADMIN), UseGuards(PermissionGuard)],
        readDecorators: [RequirePermissions(Permission.ADMIN_SYSTEM_VIEW)],
        writeDecorators: [RequirePermissions(Permission.ADMIN_SETTINGS_MANAGE)],
        currentUser: () => CurrentUser(),
      },
    }),
  ],
  providers: [MediaSettingsService],
  exports: [TunableSettingsModule, MediaSettingsService],
})
export class ImageTunableSettingsModule {}
