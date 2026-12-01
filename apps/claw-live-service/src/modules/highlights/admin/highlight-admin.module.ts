import { Global, Module } from '@nestjs/common';

import { ModelChoiceModule } from '../../model-choice/model-choice.module';
import { HighlightJobRepository } from '../jobs/repositories/highlight-job.repository';
import { HighlightProbeQuotaRepository } from '../media/repositories/highlight-probe-quota.repository';
import { HighlightPolicyAdminService } from '../policy/services/highlight-policy-admin.service';
import { HighlightAccessService } from '../shared/services/highlight-access.service';
import { HighlightAdminController } from './controllers/highlight-admin.controller';
import { HighlightPolicyAdminController } from './controllers/highlight-policy-admin.controller';
import { HighlightAdminUserRepository } from './repositories/highlight-admin-user.repository';
import { HighlightAdminRepository } from './repositories/highlight-admin.repository';
import { HighlightAdminService } from './services/highlight-admin.service';
import { HighlightAdminUserService } from './services/highlight-admin-user.service';

/**
 * The administrator's routes under `/highlights/admin` (ADMIN_HIGHLIGHTS_MANAGE): overview, jobs,
 * stop, one user's usage, policy and rollback. The YouTube app route belongs to the youtube module.
 * It exports no port.
 */
@Global()
@Module({
  imports: [ModelChoiceModule],
  controllers: [HighlightAdminController, HighlightPolicyAdminController],
  providers: [
    HighlightAdminRepository,
    HighlightAdminService,
    HighlightAdminUserRepository,
    HighlightAdminUserService,
    HighlightJobRepository,
    HighlightProbeQuotaRepository,
    HighlightAccessService,
    HighlightPolicyAdminService,
  ],
})
export class HighlightAdminModule {}
