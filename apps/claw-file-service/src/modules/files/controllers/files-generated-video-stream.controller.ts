import { Controller, HttpCode, HttpStatus, Post, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from '../../../app/decorators/public.decorator';
import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import {
  type StoreGeneratedVideoStreamQueryDto,
  storeGeneratedVideoStreamQuerySchema,
} from '../dto/store-generated-video-stream-query.dto';
import { GeneratedVideoStreamService } from '../services/generated-video-stream.service';

/**
 * A clip image-service generated, as a raw `application/octet-stream` body with `Content-Length`, `x-scan-size`
 * (equal) and `x-scan-media-class: video`; owner, name and type in the query. Service-to-service only, guarded like
 * every `/internal/files` route and never routed at the edge (rules/68). Answers `201 { fileId }` or the scan's
 * 422 / 503 and the request's 400 / 413.
 */
@UseGuards(ServiceTokenGuard)
@Controller('internal/files')
export class FilesGeneratedVideoStreamController {
  constructor(private readonly generatedVideoStreamService: GeneratedVideoStreamService) {}

  @Public()
  @Post('store-generated-video-stream')
  @HttpCode(HttpStatus.CREATED)
  async storeGeneratedVideoStream(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @Query(new ZodValidationPipe(storeGeneratedVideoStreamQuerySchema))
    query: StoreGeneratedVideoStreamQueryDto,
  ): Promise<{ fileId: string }> {
    return this.generatedVideoStreamService.store(request, response, query);
  }
}
