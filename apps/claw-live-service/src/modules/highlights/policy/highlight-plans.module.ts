import { Global, Module } from '@nestjs/common';

import { HighlightPlansController } from './controllers/highlight-plans.controller';
import { HighlightPlanLimitsService } from './services/highlight-plan-limits.service';

/**
 * The public plan list (`GET /highlights/plans`, ADR-256). Only the API loads it: the highlight
 * worker has no HTTP server. @Global like every sub-module (a spec checks it). It reads the policy
 * through the global HIGHLIGHT_POLICY_PORT.
 */
@Global()
@Module({
  controllers: [HighlightPlansController],
  providers: [HighlightPlanLimitsService],
})
export class HighlightPlansModule {}
