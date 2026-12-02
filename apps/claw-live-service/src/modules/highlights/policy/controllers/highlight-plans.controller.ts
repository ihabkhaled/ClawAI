import { Controller, Get, UseFilters } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Public } from '@claw/shared-auth';
import type { HighlightPlanLimitsResponse } from '@claw/shared-types';

import { HighlightErrorFilter } from '../../shared/filters/highlight-error.filter';
import { HIGHLIGHT_PLAN_LIMITS_THROTTLE } from '../constants/highlight-plan-limits.constants';
import { HighlightPlanLimitsService } from '../services/highlight-plan-limits.service';

/**
 * Public on purpose: the marketing page and the pricing page show these numbers to visitors who are
 * not signed in. Limits only (see `toHighlightPlanLimits`), throttled per address, cached 30 s.
 */
@UseFilters(HighlightErrorFilter)
@Controller('highlights')
export class HighlightPlansController {
  constructor(private readonly plans: HighlightPlanLimitsService) {}

  @Public()
  @Get('plans')
  @Throttle(HIGHLIGHT_PLAN_LIMITS_THROTTLE)
  list(): Promise<HighlightPlanLimitsResponse> {
    return this.plans.limits();
  }
}
