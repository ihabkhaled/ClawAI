import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { CurrentUser, Roles } from '@claw/shared-auth';
import { Permission, UserRole } from '@claw/shared-types';
import { RequirePermissions } from '@claw/shared-entitlements';

import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import type { AuthenticatedUser } from '../../../common/types/auth.types';
import { CATALOG_PROBE_RUN_ROUTE } from '../constants/catalog.constants';
import {
  type StartCatalogProbeRunDto,
  startCatalogProbeRunSchema,
} from '../dto/catalog-probe-run.dto';
import { CatalogProbeRunService } from '../services/catalog-probe-run.service';
import type { CatalogProbeRunView } from '../types/catalog.types';

/**
 * Catalogue-wide probe runs, shown on the research platforms page. The API only queues, reads and cancels; the worker
 * container does the visiting. Admin role plus `RESEARCH_PROVIDERS_MANAGE`, like the rest of the catalogue.
 */
@Controller(CATALOG_PROBE_RUN_ROUTE)
@Roles(UserRole.ADMIN)
@RequirePermissions(Permission.RESEARCH_PROVIDERS_MANAGE)
export class CatalogProbeRunController {
  constructor(private readonly runs: CatalogProbeRunService) {}

  @Get()
  recent(): Promise<CatalogProbeRunView[]> {
    return this.runs.recent();
  }

  @Get(':id')
  getOne(@Param('id') id: string): Promise<CatalogProbeRunView> {
    return this.runs.get(id);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  start(
    @Body(new ZodValidationPipe(startCatalogProbeRunSchema)) dto: StartCatalogProbeRunDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<CatalogProbeRunView> {
    return this.runs.start(dto, user.id);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  cancel(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<CatalogProbeRunView> {
    return this.runs.cancel(id, user.id);
  }
}
