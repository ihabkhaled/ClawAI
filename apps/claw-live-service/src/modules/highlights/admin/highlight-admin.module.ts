import { Global, Module } from '@nestjs/common';

import { HighlightAdminController } from './controllers/highlight-admin.controller';
import { HighlightPolicyAdminController } from './controllers/highlight-policy-admin.controller';
import { HighlightAdminRepository } from './repositories/highlight-admin.repository';
import { HighlightAdminService } from './services/highlight-admin.service';

/**
 * The administrator's routes under `/highlights/admin` (ADMIN_HIGHLIGHTS_MANAGE): overview, jobs,
 * stop, policy and rollback. The YouTube app route belongs to the youtube module. It exports no
 * port.
 */
@Global()
@Module({
  controllers: [HighlightAdminController, HighlightPolicyAdminController],
  providers: [HighlightAdminRepository, HighlightAdminService],
})
export class HighlightAdminModule {}
