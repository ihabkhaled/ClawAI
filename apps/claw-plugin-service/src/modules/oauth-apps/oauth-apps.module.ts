import { Module } from '@nestjs/common';

import { AdminAuditRepository } from '../admin-curation/repositories/admin-audit.repository';
import { AdminAuditService } from '../admin-curation/services/admin-audit.service';
import { InstallsModule } from '../installs/installs.module';
import { OAuthAppsAdminController } from './controllers/oauth-apps-admin.controller';
import { OAuthAppResolverManager } from './managers/oauth-app-resolver.manager';
import { OAuthAppsRepository } from './repositories/oauth-apps.repository';
import { OAuthAppsAdminService } from './services/oauth-apps-admin.service';

/**
 * The OAuth apps an admin registers (client id plus sealed secret). The resolver is exported for the
 * sign-in; the audit pair is provided here directly, as AdminCurationModule does for its own use.
 */
@Module({
  imports: [InstallsModule],
  controllers: [OAuthAppsAdminController],
  providers: [
    OAuthAppsRepository,
    OAuthAppResolverManager,
    OAuthAppsAdminService,
    AdminAuditRepository,
    AdminAuditService,
  ],
  exports: [OAuthAppResolverManager],
})
export class OAuthAppsModule {}
