import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';

import { Public } from '../../../app/decorators/public.decorator';
import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { CONTENT_CHECK_NO_ANSWER_POLICY } from '../constants/content-safety.constants';
import { type ContentCheckDto, contentCheckSchema } from '../dto/content-check.dto';
import { ContentSafetyService } from '../services/content-safety.service';

/**
 * The content gate on its own, for chat-service: a refused request must cost the user nothing, so it is asked
 * before the paid steps that come before the media routes (the vision read of a picture edit, the storyboard of
 * a video). Same judge, rules, codes and cache; the media route still checks the final prompt or storyboard.
 */
@Controller('internal/content-check')
@UseGuards(ServiceTokenGuard)
export class InternalContentCheckController {
  constructor(private readonly safety: ContentSafetyService) {}

  @Public()
  @Post()
  @HttpCode(HttpStatus.OK)
  async check(
    @Body(new ZodValidationPipe(contentCheckSchema)) dto: ContentCheckDto,
  ): Promise<{ allowed: true }> {
    await this.safety.assertAllowed({
      surface: dto.surface,
      userId: dto.userId,
      texts: dto.texts,
      pictures: dto.pictures ?? [],
      onNoAnswer: CONTENT_CHECK_NO_ANSWER_POLICY[dto.surface],
    });
    return { allowed: true };
  }
}
