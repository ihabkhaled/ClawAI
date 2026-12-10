import { Module } from '@nestjs/common';

import { InstallsModule } from '../installs/installs.module';
import { McpServersModule } from '../mcp-servers/mcp-servers.module';
import { OAuthController } from './controllers/oauth.controller';
import { OAuthTokensModule } from './oauth-tokens.module';
import { OAuthStatesRepository } from './repositories/oauth-states.repository';
import { OAuthSignInService } from './services/oauth-sign-in.service';

/** The sign-in routes: start (JWT) and the provider's callback. */
@Module({
  imports: [InstallsModule, McpServersModule, OAuthTokensModule],
  controllers: [OAuthController],
  providers: [OAuthSignInService, OAuthStatesRepository],
})
export class OAuthModule {}
