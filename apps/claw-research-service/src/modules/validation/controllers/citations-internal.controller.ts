import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { Public } from '@claw/shared-auth';

import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { type VerifyCitationsDto, verifyCitationsSchema } from '../dto/verify-citations.dto';
import { CitationVerificationService } from '../services/citation-verification.service';
import type { CitationCheckResult } from '../types/validation.types';

/**
 * Citation check for sibling services (chat, thread generation): a trusted caller
 * names the user it authenticated; the run must be that user's. `@Public()` lifts
 * the user JWT guard only; ServiceTokenGuard does the real check.
 */
@Public()
@UseGuards(ServiceTokenGuard)
@Controller('internal/research/citations')
export class CitationsInternalController {
  constructor(private readonly service: CitationVerificationService) {}

  @Post('verify')
  @HttpCode(HttpStatus.OK)
  async verify(
    @Body(new ZodValidationPipe(verifyCitationsSchema)) dto: VerifyCitationsDto,
  ): Promise<{ results: CitationCheckResult[] }> {
    return { results: await this.service.verify(dto.userId, dto.runId, dto.citations) };
  }
}
