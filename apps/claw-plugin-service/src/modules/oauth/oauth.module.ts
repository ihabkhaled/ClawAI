import { Module } from '@nestjs/common';

import { InstallsModule } from '../installs/installs.module';
import { McpServersModule } from '../mcp-servers/mcp-servers.module';
import { OAUTH_SIGN_IN_LISTENER } from './constants/oauth.constants';
import { OAuthController } from './controllers/oauth.controller';
import { OAuthSignInListenerRegistry } from './managers/oauth-sign-in-listener.registry';
import { OAuthTokensModule } from './oauth-tokens.module';
import { OAuthStatesRepository } from './repositories/oauth-states.repository';
import { OAuthSignInService } from './services/oauth-sign-in.service';

/** The sign-in routes: start (JWT) and the provider's callback. */
@Module({
  imports: [InstallsModule, McpServersModule, OAuthTokensModule],
  controllers: [OAuthController],
  providers: [
    OAuthSignInService,
    OAuthStatesRepository,
    OAuthSignInListenerRegistry,
    { provide: OAUTH_SIGN_IN_LISTENER, useExisting: OAuthSignInListenerRegistry },
  ],
  // The sign-in is exported so the in-chat connect flow can start one and learn how it ended.
  exports: [OAuthSignInService, OAuthSignInListenerRegistry],
})
export class OAuthModule {}
