import { Module } from '@nestjs/common';

import { AccessModule } from '../access/access.module';
import { ModelChoiceModule } from '../model-choice/model-choice.module';
import { LivePolicyAdminController } from '../policy/controllers/live-policy-admin.controller';
import { LivePolicyAdminRepository } from '../policy/repositories/live-policy-admin.repository';
import { LivePolicyAdminService } from '../policy/services/live-policy-admin.service';
import { AdminController } from './controllers/admin.controller';
import { AdminOverviewRepository } from './repositories/admin-overview.repository';
import { AdminUserUsageRepository } from './repositories/admin-user-usage.repository';
import { AdminOverviewService } from './services/admin-overview.service';
import { AdminUserUsageService } from './services/admin-user-usage.service';

/** Admin overview, emergency stop and the versioned policy routes (ADMIN_LIVE_MANAGE). */
@Module({
  imports: [AccessModule, ModelChoiceModule],
  controllers: [AdminController, LivePolicyAdminController],
  providers: [
    AdminOverviewRepository,
    AdminOverviewService,
    AdminUserUsageRepository,
    AdminUserUsageService,
    LivePolicyAdminRepository,
    LivePolicyAdminService,
  ],
})
export class AdminModule {}
