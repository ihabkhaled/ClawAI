import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';

import { Public } from '../../../app/decorators/public.decorator';
import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { type TurnIntentRequestDto, turnIntentRequestSchema } from '../dto/turn-intent-request.dto';
import { TurnIntentService } from '../services/turn-intent.service';
import type { TurnIntentReading } from '../types/file-understanding.types';

/**
 * `@Public()` lifts the user JWT guard only; `ServiceTokenGuard` does the real check. The caller
 * (chat-service) names a user it has already signed in.
 */
@Public()
@UseGuards(ServiceTokenGuard)
@Controller('internal/routing/turn-intent')
export class TurnIntentInternalController {
  constructor(private readonly service: TurnIntentService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  async read(
    @Body(new ZodValidationPipe(turnIntentRequestSchema)) request: TurnIntentRequestDto,
  ): Promise<TurnIntentReading> {
    return this.service.read(request);
  }
}
