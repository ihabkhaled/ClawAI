import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  MessageEvent,
  Param,
  Post,
  Query,
  Sse,
  UseGuards,
} from '@nestjs/common';
import { type Observable } from 'rxjs';
import { Public } from '../../../app/decorators/public.decorator';
import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import type { StoredFileRef } from '../../../common/types';
import { ImageGenerationService } from '../services/image-generation.service';
import { ImageGenerationEventsService } from '../services/image-generation-events.service';
import {
  type CancelImageDto,
  cancelImageSchema,
  type GenerateImageDto,
  generateImageSchema,
  type LinkAssistantMessageDto,
  linkAssistantMessageSchema,
  type RetryAlternateImageDto,
  retryAlternateImageSchema,
  type StoredImageFileQueryDto,
  storedImageFileQuerySchema,
} from '../dto/generate-image.dto';

// `@Public()` only skips the USER JWT guard — a service has no user token.
// `ServiceTokenGuard` is what actually authenticates every route here.
@Controller('internal/images')
@UseGuards(ServiceTokenGuard)
export class InternalImageController {
  constructor(
    private readonly imageService: ImageGenerationService,
    private readonly eventsService: ImageGenerationEventsService,
  ) {}

  @Public()
  @Post('generate')
  async generate(
    @Body(new ZodValidationPipe(generateImageSchema)) dto: GenerateImageDto,
  ): Promise<{ generationId: string; status: string; provider: string; model: string }> {
    const record = await this.imageService.enqueueGeneration(dto);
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
    return this.imageService.getById(generationId);
  }

  /** The file-service id of the finished media, for its owner only: "make that a jpg". */
  @Public()
  @Get(':generationId/stored-file')
  async getStoredFile(
    @Param('generationId') generationId: string,
    @Query(new ZodValidationPipe(storedImageFileQuerySchema)) query: StoredImageFileQueryDto,
  ): Promise<StoredFileRef> {
    return this.imageService.getStoredFileForUser(generationId, query.userId);
  }

  @Public()
  @Post(':generationId/assistant-message')
  @HttpCode(HttpStatus.OK)
  async linkAssistantMessage(
    @Param('generationId') generationId: string,
    @Body(new ZodValidationPipe(linkAssistantMessageSchema)) body: LinkAssistantMessageDto,
  ): Promise<{ linked: number }> {
    const linked = await this.imageService.linkAssistantMessage(
      generationId,
      body.userId,
      body.assistantMessageId,
    );
    return { linked };
  }

  @Public()
  @Post(':generationId/cancel')
  @HttpCode(HttpStatus.OK)
  async cancel(
    @Param('generationId') generationId: string,
    @Body(new ZodValidationPipe(cancelImageSchema)) body: CancelImageDto,
  ): Promise<{ id: string; status: string; cancelled: boolean }> {
    return this.imageService.cancelGenerationForService(generationId, body.userId);
  }

  @Public()
  @Post(':generationId/retry')
  async retry(
    @Param('generationId') generationId: string,
  ): Promise<{ generationId: string; status: string }> {
    const record = await this.imageService.retryGeneration(generationId);
    return { generationId: record.id, status: record.status };
  }

  @Public()
  @Post(':generationId/retry-alternate')
  async retryAlternate(
    @Param('generationId') generationId: string,
    @Body(new ZodValidationPipe(retryAlternateImageSchema)) body: RetryAlternateImageDto,
  ): Promise<{ generationId: string; status: string; provider: string; model: string }> {
    const record = await this.imageService.retryWithAlternateModel(
      generationId,
      body.provider,
      body.model,
    );
    return {
      generationId: record.id,
      status: record.status,
      provider: record.provider,
      model: record.model,
    };
  }

  @Public()
  @Sse(':generationId/events')
  events(@Param('generationId') generationId: string): Observable<MessageEvent> {
    return this.eventsService.subscribe(generationId);
  }
}
