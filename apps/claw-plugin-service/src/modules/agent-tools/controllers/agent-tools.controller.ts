import { Controller, Get, Header } from '@nestjs/common';
import { CurrentUser } from '@claw/shared-auth';
import { RequirePermissions } from '@claw/shared-entitlements';
import { type AuthenticatedUser, Permission } from '@claw/shared-types';

import { AGENT_TOOLS_CACHE_CONTROL } from '../constants/agent-tools.constants';
import { AgentToolsService } from '../services/agent-tools.service';
import type { AgentToolsView } from '../types/agent-tools.types';

/** GET /plugins/agent-tools: the tools the caller's own coding agent may offer, for the JWT user only. */
@Controller('plugins/agent-tools')
export class AgentToolsController {
  constructor(private readonly service: AgentToolsService) {}

  @Get()
  @RequirePermissions(Permission.PLUGINS_USE)
  @Header('Cache-Control', AGENT_TOOLS_CACHE_CONTROL)
  list(@CurrentUser() user: AuthenticatedUser): Promise<AgentToolsView> {
    return this.service.list(user.id);
  }
}
