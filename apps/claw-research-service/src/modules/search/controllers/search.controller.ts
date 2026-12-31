import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '@claw/shared-auth';
import { RequirePermissions } from '@claw/shared-entitlements';
import { Permission } from '@claw/shared-types';

import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { DirectResearchMoneyService } from '../../governance/services/direct-research-money.service';
import { ResearchAccessGuard } from '../../runtime-crawl/guards/research-access.guard';
import { type ExecuteSearchDto, executeSearchSchema } from '../dto/execute-search.dto';
import { SearchExecutionService } from '../services/search-execution.service';
import { forModelReader } from '../utilities/search-model-safety.utility';
import type { AuthenticatedUser } from '../../../common/types/auth.types';
import type { SearchRun } from '../../../generated/prisma';
import type { SearchExecutionResult } from '../types/search-execution-result.types';

// POST /research/search is the ACTION endpoint the in-chat / in-compare
// research selector + the compare ResearchEnricher call — it stays on
// RESEARCH_USE so normal users can use the feature. The GET runs endpoints
// only back the standalone Research UI (admin observability) and are
// method-overridden to ADMIN_SYSTEM_VIEW so they match the gated FE pages.
//
// The POST spends a search, and the coding agent calls it with only a user
// token, so it also asks the plan's research unlock (`ResearchAccessGuard`,
// before the body is read). Holding RESEARCH_USE alone is not enough.
@Controller('research/search')
@RequirePermissions(Permission.RESEARCH_USE)
export class SearchController {
  constructor(
    private readonly service: SearchExecutionService,
    private readonly money: DirectResearchMoneyService,
  ) {}

  @Post()
  @UseGuards(ResearchAccessGuard)
  @HttpCode(HttpStatus.OK)
  async execute(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(executeSearchSchema)) dto: ExecuteSearchDto,
  ): Promise<SearchExecutionResult> {
    const answer = await this.money.run(user.id, () => this.service.execute(user.id, dto));
    return dto.forModel === true ? forModelReader(answer) : answer;
  }

  @Get('runs')
  @RequirePermissions(Permission.ADMIN_SYSTEM_VIEW)
  listRuns(
    @CurrentUser() user: AuthenticatedUser,
    @Query('limit') limit?: string,
  ): Promise<SearchRun[]> {
    const parsed = limit === undefined ? 20 : Number.parseInt(limit, 10);
    const safe = Number.isFinite(parsed) && parsed > 0 && parsed <= 100 ? parsed : 20;
    return this.service.listRuns(user.id, safe);
  }

  @Get('runs/:id')
  @RequirePermissions(Permission.ADMIN_SYSTEM_VIEW)
  getRun(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string): Promise<SearchRun> {
    return this.service.getRun(id, user.id);
  }
}
