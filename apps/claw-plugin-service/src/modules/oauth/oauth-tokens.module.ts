import { Module } from '@nestjs/common';

import { EgressModule } from '../egress/egress.module';
import { InstallsModule } from '../installs/installs.module';
import { OAuthTokenClient } from './clients/oauth-token.client';
import { OAuthTargetManager } from './managers/oauth-target.manager';
import { OAuthTokenManager } from './managers/oauth-token.manager';
import { OAuthCredentialsRepository } from './repositories/oauth-credentials.repository';
import { OAuthTargetsRepository } from './repositories/oauth-targets.repository';

/** The stored tokens and their refresh. A leaf the MCP server and runtime modules can import. */
@Module({
  imports: [EgressModule, InstallsModule],
  providers: [
    OAuthTokenClient,
    OAuthTargetManager,
    OAuthTokenManager,
    OAuthCredentialsRepository,
    OAuthTargetsRepository,
  ],
  exports: [OAuthTokenClient, OAuthTargetManager, OAuthTokenManager],
})
export class OAuthTokensModule {}
