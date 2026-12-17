import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser, Roles } from '@claw/shared-auth';
import { type PaginatedResult, Permission, UserRole } from '@claw/shared-types';
import { RequirePermissions } from '@claw/shared-entitlements';

import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import type { AuthenticatedUser } from '../../../common/types/auth.types';
import type { ResearchCatalogProbe } from '../../../generated/prisma';
import { CATALOG_ADMIN_ROUTE, CATALOG_PROBE_HISTORY_TAKE } from '../constants/catalog.constants';
import { type ImportCatalogProbesDto, importCatalogProbesSchema } from '../dto/catalog-import.dto';
import { type CatalogListQueryDto, catalogListQuerySchema } from '../dto/catalog-list-query.dto';
import {
  type CreateCatalogSourceDto,
  createCatalogSourceSchema,
  type UpdateCatalogSourceDto,
  updateCatalogSourceSchema,
} from '../dto/catalog-source.dto';
import { CatalogProbeRepository } from '../repositories/catalog-probe.repository';
import { CatalogAdminService } from '../services/catalog-admin.service';
import { CatalogImportService } from '../services/catalog-import.service';
import { CatalogProbeService } from '../services/catalog-probe.service';
import type {
  CatalogImportSummary,
  CatalogProbeOutcome,
  CatalogSourceView,
} from '../types/catalog.types';

/**
 * Admin surface of the source catalogue, shown on the research platforms page. Admin role plus
 * `RESEARCH_PROVIDERS_MANAGE` (the research providers page's permission) on every route; every change is audited.
 */
@Controller(CATALOG_ADMIN_ROUTE)
@Roles(UserRole.ADMIN)
@RequirePermissions(Permission.RESEARCH_PROVIDERS_MANAGE)
export class CatalogAdminController {
  constructor(
    private readonly admin: CatalogAdminService,
    private readonly probe: CatalogProbeService,
    private readonly importer: CatalogImportService,
    private readonly probes: CatalogProbeRepository,
  ) {}

  @Get()
  list(
    @Query(new ZodValidationPipe(catalogListQuerySchema)) query: CatalogListQueryDto,
  ): Promise<PaginatedResult<CatalogSourceView>> {
    return this.admin.list(query);
  }

  @Get(':id')
  getOne(@Param('id') id: string): Promise<CatalogSourceView> {
    return this.admin.getById(id);
  }

  @Get(':id/probes')
  async history(@Param('id') id: string): Promise<ResearchCatalogProbe[]> {
    await this.admin.loadOrThrow(id);
    return this.probes.listForSource(id, CATALOG_PROBE_HISTORY_TAKE);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(
    @Body(new ZodValidationPipe(createCatalogSourceSchema)) dto: CreateCatalogSourceDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<CatalogSourceView> {
    return this.admin.create(dto, user.id);
  }

  @Post('import')
  @HttpCode(HttpStatus.OK)
  importProbes(
    @Body(new ZodValidationPipe(importCatalogProbesSchema)) dto: ImportCatalogProbesDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<CatalogImportSummary> {
    return this.importer.importProbes(dto, user.id);
  }

  @Patch(':id')
  update(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateCatalogSourceSchema)) dto: UpdateCatalogSourceDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<CatalogSourceView> {
    return this.admin.update(id, dto, user.id);
  }

  @Delete(':id')
  remove(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<CatalogSourceView | null> {
    return this.admin.remove(id, user.id);
  }

  @Post(':id/probe')
  @HttpCode(HttpStatus.OK)
  probeNow(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<CatalogProbeOutcome> {
    return this.probe.probeNow(id, user.id);
  }
}
