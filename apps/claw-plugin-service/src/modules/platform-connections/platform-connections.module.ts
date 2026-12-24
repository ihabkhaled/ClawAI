import { Module } from '@nestjs/common';

import { OAuthTokensModule } from '../oauth/oauth-tokens.module';
import { RuntimeModule } from '../runtime/runtime.module';
import { RuntimeSettingsModule } from '../runtime-settings/runtime-settings.module';
import { PlatformConnectionsController } from './controllers/platform-connections.controller';
import { ConnectionPresenterManager } from './managers/connection-presenter.manager';
import { PlatformReadinessManager } from './managers/platform-readiness.manager';
import { PlatformConnectionsRepository } from './repositories/platform-connections.repository';
import { PlatformConnectionsService } from './services/platform-connections.service';

/**
 * The user's platform connections (K2): the list with per-tool permissions, changing a permission and
 * disconnecting. Platform readiness (does an admin app exist) lives here so the admin bulk publish and the
 * connect flow share one answer.
 */
@Module({
  imports: [RuntimeModule, OAuthTokensModule, RuntimeSettingsModule],
  controllers: [PlatformConnectionsController],
  providers: [
    PlatformConnectionsService,
    PlatformConnectionsRepository,
    PlatformReadinessManager,
    ConnectionPresenterManager,
  ],
  exports: [PlatformReadinessManager, PlatformConnectionsRepository],
})
export class PlatformConnectionsModule {}
