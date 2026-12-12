import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import { CurrentUser } from '@claw/shared-auth';
import { RequirePermissions } from '@claw/shared-entitlements';
import { Permission } from '@claw/shared-types';

import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { type ExecuteResearchDto, executeResearchSchema } from '../dto/execute-research.dto';
import { ResearchService } from '../services/research.service';
import type { AuthenticatedUser } from '../../../common/types/auth.types';
import type { ResearchRunView } from '../types/research-run-view.types';

// All /research/runs/* endpoints back the standalone Research UI's "Research
// Runs" page (admin observability) — the compare ResearchEnricher uses
// /research/search + /research/fetch directly, not this workflow runner. So
// the whole controller moves to ADMIN_SYSTEM_VIEW to match the FE page gate.
@Controller('research/runs')
@RequirePermissions(Permission.ADMIN_SYSTEM_VIEW)
export class ResearchController {
  constructor(private readonly service: ResearchService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  run(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(executeResearchSchema)) dto: ExecuteResearchDto,
  ): Promise<ResearchRunView> {
    return this.service.runForUser(user.id, dto);
  }

  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query('limit') limit?: string,
  ): Promise<ResearchRunView[]> {
    const parsed = limit === undefined ? 20 : Number.parseInt(limit, 10);
    const safe = Number.isFinite(parsed) && parsed > 0 && parsed <= 100 ? parsed : 20;
    return this.service.listRunsForList(user.id, safe);
  }

  @Get(':id')
  getOne(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ): Promise<ResearchRunView> {
    return this.service.getRunOrThrow(id, user.id);
  }
}
