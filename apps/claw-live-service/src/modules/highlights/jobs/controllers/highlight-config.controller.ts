import { Controller, Get, UseFilters } from '@nestjs/common';
import { CurrentUser } from '@claw/shared-auth';
import { type AuthenticatedUser, type HighlightConfigResponse } from '@claw/shared-types';

import { HighlightErrorFilter } from '../../shared/filters/highlight-error.filter';
import { HighlightConfigService } from '../services/highlight-config.service';

/**
 * Answers while the feature is off and to a caller without access: the frontend decides from it
 * what to show. No permission on the route.
 */
@UseFilters(HighlightErrorFilter)
@Controller('highlights')
export class HighlightConfigController {
  constructor(private readonly configs: HighlightConfigService) {}

  @Get('config')
  config(@CurrentUser() user: AuthenticatedUser): Promise<HighlightConfigResponse> {
    return this.configs.config(user.id);
  }
}
