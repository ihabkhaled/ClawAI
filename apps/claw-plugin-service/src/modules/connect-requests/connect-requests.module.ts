import { Module } from '@nestjs/common';

import { InstallsModule } from '../installs/installs.module';
import { RuntimeModule } from '../runtime/runtime.module';
import { OAuthModule } from '../oauth/oauth.module';
import { ConnectCompletionModule } from './connect-completion.module';
import { ConnectRequestsController } from './controllers/connect-requests.controller';
import { InternalConnectRequestsController } from './controllers/internal-connect-requests.controller';
import { ConnectFlowManager } from './managers/connect-flow.manager';
import { ConnectSettingsManager } from './managers/connect-settings.manager';
import { PlatformCandidatesManager } from './managers/platform-candidates.manager';
import { OAuthConnectSignInAdapter } from './ports/oauth-connect-sign-in.adapter';
import { ConnectSignInListener } from './listeners/connect-sign-in.listener';
import { ConnectSignInPort } from './ports/connect-sign-in.port';
import { ConnectSettingsRepository } from './repositories/connect-settings.repository';
import { PlatformsRepository } from './repositories/platforms.repository';
import { ConnectRequestsService } from './services/connect-requests.service';

/** The in-chat "connect this platform first" card and the platform list a chat turn weighs. */
@Module({
  imports: [InstallsModule, OAuthModule, RuntimeModule, ConnectCompletionModule],
  controllers: [ConnectRequestsController, InternalConnectRequestsController],
  providers: [
    ConnectRequestsService,
    ConnectSignInListener,
    ConnectFlowManager,
    PlatformCandidatesManager,
    ConnectSettingsManager,
    ConnectSettingsRepository,
    PlatformsRepository,
    { provide: ConnectSignInPort, useClass: OAuthConnectSignInAdapter },
  ],
  exports: [ConnectRequestsService],
})
export class ConnectRequestsModule {}
