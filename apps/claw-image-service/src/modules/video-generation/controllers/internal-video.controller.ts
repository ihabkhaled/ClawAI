import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';

import { Public } from '../../../app/decorators/public.decorator';
import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import type { StoredFileRef } from '../../../common/types';
import {
  type CancelVideoDto,
  cancelVideoSchema,
  type GenerateVideoDto,
  generateVideoSchema,
  type LinkVideoAssistantMessageDto,
  linkVideoAssistantMessageSchema,
  type StoredVideoFileQueryDto,
  storedVideoFileQuerySchema,
} from '../dto/generate-video.dto';
import { VideoGenerationService } from '../services/video-generation.service';

// `@Public()` only skips the USER JWT guard: a service has no user token.
// `ServiceTokenGuard` is what authenticates every route here.
@Controller('internal/videos')
@UseGuards(ServiceTokenGuard)
export class InternalVideoController {
  constructor(private readonly videoService: VideoGenerationService) {}

  @Public()
  @Post('generate')
  async generate(
    @Body(new ZodValidationPipe(generateVideoSchema)) dto: GenerateVideoDto,
  ): Promise<{ generationId: string; status: string; provider: string; model: string }> {
    const record = await this.videoService.enqueueGeneration(dto);
    return {
      generationId: record.id,
      status: record.status,
      provider: record.provider,
      model: record.model,
    };
  }

  @Public()
  @Get(':generationId')
  async getGeneration(@Param('generationId') generationId: string): Promise<unknown> {
    return this.videoService.getById(generationId);
  }

  /** The file-service id of the finished media, for its owner only: "make that an mp3". */
  @Public()
  @Get(':generationId/stored-file')
  async getStoredFile(
    @Param('generationId') generationId: string,
    @Query(new ZodValidationPipe(storedVideoFileQuerySchema)) query: StoredVideoFileQueryDto,
  ): Promise<StoredFileRef> {
    return this.videoService.getStoredFileForUser(generationId, query.userId);
  }

  @Public()
  @Post(':generationId/cancel')
  @HttpCode(HttpStatus.OK)
  async cancel(
    @Param('generationId') generationId: string,
    @Body(new ZodValidationPipe(cancelVideoSchema)) body: CancelVideoDto,
  ): Promise<{ id: string; status: string; cancelled: boolean }> {
    return this.videoService.cancelGenerationForUser(generationId, body.userId);
  }

  @Public()
  @Post(':generationId/assistant-message')
  @HttpCode(HttpStatus.OK)
  async linkAssistantMessage(
    @Param('generationId') generationId: string,
    @Body(new ZodValidationPipe(linkVideoAssistantMessageSchema))
    body: LinkVideoAssistantMessageDto,
  ): Promise<{ linked: number }> {
    const linked = await this.videoService.linkAssistantMessage(
      generationId,
      body.userId,
      body.assistantMessageId,
    );
    return { linked };
  }
}
