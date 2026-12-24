import { Body, Controller, Get, HttpCode, HttpStatus, Post, Res, UseGuards } from '@nestjs/common';
import { type Response } from 'express';

import { Public } from '../../../app/decorators/public.decorator';
import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { callerSignal } from '../../files/utilities/caller-signal.utility';
import {
  type ComposeDto,
  composeSchema,
  type ComposeStopDto,
  composeStopSchema,
} from '../dto/compose.dto';
import { ComposeService } from '../services/compose.service';
import type { ComposeCapabilities, ComposeResponse } from '../types/compose.types';

/**
 * Service-to-service only (image-service). The user is named in the body and every asset is checked
 * against that user. A spec that could be read always answers 200 with one result: a file, or a
 * `FileErrorCode` that says why there is none. Hanging up before the answer is a Stop.
 */
@UseGuards(ServiceTokenGuard)
@Controller('internal/files/compose')
export class ComposeInternalController {
  constructor(private readonly compose: ComposeService) {}

  @Public()
  @Post()
  @HttpCode(HttpStatus.OK)
  run(
    @Body(new ZodValidationPipe(composeSchema)) body: ComposeDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ComposeResponse> {
    return this.compose.run(body, callerSignal(response));
  }

  /** Ends a render that waits or runs. Answers whether there was one. */
  @Public()
  @Post('stop')
  @HttpCode(HttpStatus.OK)
  stop(@Body(new ZodValidationPipe(composeStopSchema)) body: ComposeStopDto): {
    stopped: boolean;
  } {
    return this.compose.stop(body);
  }

  /** Whether renders are on, and how long to wait for an answer. */
  @Public()
  @Get('capabilities')
  capabilities(): ComposeCapabilities {
    return this.compose.capabilities();
  }
}
