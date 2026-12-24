import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { type Response } from 'express';

import { Public } from '../../../app/decorators/public.decorator';
import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import {
  type FileTransformDto,
  fileTransformSchema,
  type FinishedTransformDto,
  finishedTransformSchema,
} from '../dto/file-transform.dto';
import { FileTransformService } from '../services/file-transform.service';
import type {
  FileTransformCapabilities,
  FileTransformResponse,
  TransformResult,
} from '../types/file-transform.types';
import { callerSignal } from '../../files/utilities/caller-signal.utility';

/**
 * Service-to-service only (chat-service). The user is named in the body and every source is checked
 * against that user. A request that could be read always answers 200 with one result per asked
 * format: files, or a `FileErrorCode` that says why there are none.
 */
@UseGuards(ServiceTokenGuard)
@Controller('internal/files/transform')
export class FileTransformInternalController {
  constructor(private readonly transforms: FileTransformService) {}

  @Public()
  @Post()
  @HttpCode(HttpStatus.OK)
  async run(
    @Body(new ZodValidationPipe(fileTransformSchema)) body: FileTransformDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<FileTransformResponse> {
    return this.transforms.run(body, callerSignal(response));
  }

  /**
   * What a slot that was counted already gave, for a caller that restarted before it read the answer.
   * Null when nothing is kept for this user.
   */
  @Public()
  @Get('finished')
  finished(
    @Query(new ZodValidationPipe(finishedTransformSchema)) query: FinishedTransformDto,
  ): Promise<{ result: TransformResult | null }> {
    return this.transforms.finished(query);
  }

  /** The engines that are on, and how long to wait for an answer. */
  @Public()
  @Get('capabilities')
  capabilities(): FileTransformCapabilities {
    return this.transforms.capabilities();
  }
}
