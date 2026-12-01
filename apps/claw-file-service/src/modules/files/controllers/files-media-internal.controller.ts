import {
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import { type Response } from 'express';
import { Public } from '../../../app/decorators/public.decorator';
import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { TRANSCRIBE_CALLER_TIMEOUT_HEADER } from '../constants/transcription-deadline.constants';
import { type TranscribeMediaDto, transcribeMediaSchema } from '../dto/transcribe-media.dto';
import { TranscriptionMediaService } from '../services/transcription-media.service';
import { type TranscribeMediaResult } from '../types/transcribe-media.types';
import { watchTranscribeCaller } from '../utilities/transcribe-caller.utility';

/**
 * ADR-251, service-to-service only. `@Public()` lifts the user JWT; ServiceTokenGuard is the real
 * check. `userId` is deliberately absent: the platform pays and no wallet is named.
 */
@UseGuards(ServiceTokenGuard)
@Controller('internal/files')
export class FilesMediaInternalController {
  constructor(private readonly transcriptionMediaService: TranscriptionMediaService) {}

  @Public()
  @Post('transcribe-media')
  @HttpCode(HttpStatus.OK)
  async transcribeMedia(
    @Body(new ZodValidationPipe(transcribeMediaSchema)) body: TranscribeMediaDto,
    @Headers(TRANSCRIBE_CALLER_TIMEOUT_HEADER) callerTimeout: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<TranscribeMediaResult> {
    return this.transcriptionMediaService.transcribeMedia(
      body,
      watchTranscribeCaller(response, callerTimeout),
    );
  }
}
