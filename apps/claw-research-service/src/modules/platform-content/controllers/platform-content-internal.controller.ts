import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { Public } from '@claw/shared-auth';

import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import {
  type ReadPlatformContentDto,
  readPlatformContentSchema,
} from '../dto/read-platform-content.dto';
import { PlatformContentService } from '../services/platform-content.service';
import type { PlatformContentOutcome } from '../types/platform-content.types';

/**
 * Chat reads one public platform link (ADR-225, ADR-271). Like `internal/research/fetch`, the user JWT guard is
 * lifted and ServiceTokenGuard is the real check; the caller has applied the plan gate. nginx never routes
 * `/api/v1/internal/` (rule 68).
 */
@Public()
@UseGuards(ServiceTokenGuard)
@Controller('internal/platform-content')
export class PlatformContentInternalController {
  constructor(private readonly service: PlatformContentService) {}

  @Post('read')
  @HttpCode(HttpStatus.OK)
  read(
    @Body(new ZodValidationPipe(readPlatformContentSchema)) dto: ReadPlatformContentDto,
  ): Promise<PlatformContentOutcome> {
    return this.service.read(dto);
  }
}
