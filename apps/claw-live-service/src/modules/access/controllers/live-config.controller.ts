import { Controller, Get } from '@nestjs/common';
import { CurrentUser } from '@claw/shared-auth';
import { type AuthenticatedUser } from '@claw/shared-types';

import { LiveAccessService } from '../services/live-access.service';
import type { LiveConfigView } from '../types/live-access.types';

/** What the interface shows of Live & Videos for the caller. No permission: it answers "no" too. */
@Controller('live/config')
export class LiveConfigController {
  constructor(private readonly access: LiveAccessService) {}

  @Get()
  config(@CurrentUser() user: AuthenticatedUser): Promise<LiveConfigView> {
    return this.access.config(user.id);
  }
}
