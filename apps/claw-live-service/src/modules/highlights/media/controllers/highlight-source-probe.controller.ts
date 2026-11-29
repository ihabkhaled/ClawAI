import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '@claw/shared-auth';
import { PermissionGuard, RequirePermissions } from '@claw/shared-entitlements';
import {
  type AuthenticatedUser,
  type HighlightProbeRequest,
  type HighlightProbeResponse,
  Permission,
} from '@claw/shared-types';

import { ZodValidationPipe } from '../../../../app/pipes/zod-validation.pipe';
import { HighlightErrorFilter } from '../../shared/filters/highlight-error.filter';
import { HIGHLIGHT_PROBE_THROTTLE } from '../constants/highlight-source.constants';
import { highlightProbeBodySchema } from '../dto/highlight-source-probe.dto';
import { HighlightProbeRouteService } from '../services/highlight-probe-route.service';

@UseGuards(PermissionGuard)
@RequirePermissions(Permission.HIGHLIGHTS_USE)
@UseFilters(HighlightErrorFilter)
@Controller('highlights/sources')
export class HighlightSourceProbeController {
  constructor(private readonly probes: HighlightProbeRouteService) {}

  @Post('probe')
  @HttpCode(HttpStatus.OK)
  @Throttle(HIGHLIGHT_PROBE_THROTTLE)
  probe(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(highlightProbeBodySchema)) body: HighlightProbeRequest,
  ): Promise<HighlightProbeResponse> {
    return this.probes.probe(user.id, body.url);
  }
}
