import { Body, Controller, Post } from '@nestjs/common';

import { CurrentUser } from '../../../app/decorators/current-user.decorator';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { type AuthenticatedUser } from '../../../common/types';
import { DEEP_RESEARCH_SURFACE_PREFLIGHT_SCHEMA } from '../constants/deep-research-surface-preflight-schema.constants';
import { DeepResearchSurfacePreflightManager } from '../managers/deep-research-surface-preflight.manager';
import type {
  DeepResearchSurfacePreflight,
  DeepResearchSurfacePreflightBody,
} from '../types/deep-research-surface.types';

@Controller('deep-research/surfaces')
export class DeepResearchSurfaceController {
  constructor(private readonly preflight: DeepResearchSurfacePreflightManager) {}

  /** What EVERY model of a Compare, a chain, a pipeline or a lab would take together from the user's allowance. */
  @Post('preflight')
  check(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(DEEP_RESEARCH_SURFACE_PREFLIGHT_SCHEMA))
    dto: DeepResearchSurfacePreflightBody,
  ): Promise<DeepResearchSurfacePreflight> {
    return this.preflight.check(user.id, dto.models);
  }
}
