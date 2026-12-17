import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { Public } from '@claw/shared-auth';

import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { CATALOG_INTERNAL_ROUTE } from '../constants/catalog.constants';
import {
  type CatalogCandidatesQueryDto,
  catalogCandidatesQuerySchema,
  type CatalogSourcesQueryDto,
  catalogSourcesQuerySchema,
} from '../dto/catalog-query.dto';
import { CatalogQueryService } from '../services/catalog-query.service';
import type { CatalogDiscoveryCandidate, CatalogSourceBrief } from '../types/catalog.types';

/**
 * What the planner and discovery slices ask the catalogue. Service token only (the user JWT guard is lifted, as on
 * `internal/research/fetch`); the caller has applied its own gates and names the user whose page allowance the feed
 * reads count against.
 */
@Public()
@UseGuards(ServiceTokenGuard)
@Controller(CATALOG_INTERNAL_ROUTE)
export class CatalogInternalController {
  constructor(private readonly query: CatalogQueryService) {}

  @Get('sources')
  sources(
    @Query(new ZodValidationPipe(catalogSourcesQuerySchema)) query: CatalogSourcesQueryDto,
  ): Promise<CatalogSourceBrief[]> {
    return this.query.sourcesFor(query);
  }

  @Get('candidates')
  candidates(
    @Query(new ZodValidationPipe(catalogCandidatesQuerySchema)) query: CatalogCandidatesQueryDto,
  ): Promise<CatalogDiscoveryCandidate[]> {
    return this.query.candidatesFor(query);
  }
}
