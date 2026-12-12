import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { TunableSettingsModule } from '../tunable-settings/tunable-settings.module';
import { UsersModule } from '../users/users.module';
import { DeploymentStatusFileAdapter } from './adapters/deployment-status-file.adapter';
import { GithubActionsAdapter } from './adapters/github-actions.adapter';
import { DeploymentCredentialRepository } from './repositories/deployment-credential.repository';
import { DeploymentAdminController } from './controllers/deployment-admin.controller';
import { DeploymentInternalController } from './controllers/deployment-internal.controller';
import { DeploymentService } from './services/deployment.service';

@Module({
  imports: [AuthModule, UsersModule, TunableSettingsModule],
  controllers: [DeploymentAdminController, DeploymentInternalController],
  providers: [
    DeploymentService,
    DeploymentStatusFileAdapter,
    GithubActionsAdapter,
    DeploymentCredentialRepository,
  ],
})
export class DeploymentModule {}
