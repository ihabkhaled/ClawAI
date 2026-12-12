import { Module } from '@nestjs/common';
import { CurrentUser, Roles } from '@claw/shared-auth';
import { RequirePermissions } from '@claw/shared-entitlements';
import { TunableSettingsModule as SharedTunableSettingsModule } from '@claw/shared-settings-nest';
import { Permission, UserRole } from '@claw/shared-types';

import { PrismaService } from '../../infrastructure/database/prisma/prisma.service';
import { THREAD_GENERATION_METRICS_PREFIX } from '../metrics/constants/thread-generation-metrics.constants';
import { ThreadGenerationMetricsModule } from '../metrics/thread-generation-metrics.module';
import { ThreadGenerationMetricsService } from '../metrics/services/thread-generation-metrics.service';
import {
  TUNABLE_SETTINGS_AUDIT_SERVICE_NAME,
  TUNABLE_SETTINGS_ROUTE_PREFIX,
} from './constants/tunable-settings.constants';
import { threadGenerationSettingsRegistry } from './settings/thread-generation.settings';
import { createSettingsException } from './utilities/create-settings-exception.utility';
import { ThreadGenerationSettingsActorResolver } from './utilities/thread-generation-settings-actor.resolver';

/**
 * thread-generation-service hosts the settings registry for its own keys (rule 76, ADR-295, ADR-300). It is the
 * shared package registered once: this wrapper is the single instance, so there is one seed, one reader and one
 * metrics section. Other modules import THIS module and inject `CachedSettingsReader` to read a key; they never
 * read the table themselves.
 */
@Module({
  imports: [
    SharedTunableSettingsModule.register({
      registry: threadGenerationSettingsRegistry,
      imports: [ThreadGenerationMetricsModule],
      prisma: PrismaService,
      actorResolver: ThreadGenerationSettingsActorResolver,
      createException: createSettingsException,
      metrics: {
        prefix: THREAD_GENERATION_METRICS_PREFIX,
        registrar: ThreadGenerationMetricsService,
      },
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
