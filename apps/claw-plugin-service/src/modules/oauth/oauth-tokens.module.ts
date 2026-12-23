import { Module } from '@nestjs/common';

import { EgressModule } from '../egress/egress.module';
import { HostRulesModule } from '../host-rules/host-rules.module';
import { InstallsModule } from '../installs/installs.module';
import { OAuthAppsModule } from '../oauth-apps/oauth-apps.module';
import { RuntimeSettingsModule } from '../runtime-settings/runtime-settings.module';
import { OAuthDiscoveryClient } from './clients/oauth-discovery.client';
import { OAuthTokenClient } from './clients/oauth-token.client';
import { OAuthDiscoveryManager } from './managers/oauth-discovery.manager';
import { OAuthTargetManager } from './managers/oauth-target.manager';
import { OAuthTokenManager } from './managers/oauth-token.manager';
import { OAuthCredentialsRepository } from './repositories/oauth-credentials.repository';
import { OAuthDiscoveryRepository } from './repositories/oauth-discovery.repository';
import { OAuthTargetsRepository } from './repositories/oauth-targets.repository';

/** The stored tokens, their refresh and revocation, and discovery. A leaf the MCP server and runtime modules can import. */
@Module({
  imports: [EgressModule, HostRulesModule, InstallsModule, OAuthAppsModule, RuntimeSettingsModule],
  providers: [
    OAuthTokenClient,
    OAuthDiscoveryClient,
    OAuthDiscoveryRepository,
    OAuthDiscoveryManager,
    OAuthTargetManager,
    OAuthTokenManager,
    OAuthCredentialsRepository,
    OAuthTargetsRepository,
  ],
  exports: [OAuthTokenClient, OAuthTargetManager, OAuthTokenManager, OAuthDiscoveryManager],
})
export class OAuthTokensModule {}
