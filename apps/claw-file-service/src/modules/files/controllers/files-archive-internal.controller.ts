import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import { type Response } from 'express';
import { Public } from '../../../app/decorators/public.decorator';
import { ServiceTokenGuard } from '../../../app/guards/service-token.guard';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { type ArchiveOperationDto, archiveOperationSchema } from '../dto/archive-operation.dto';
import {
  type InternalFileContentQueryDto,
  internalFileContentQuerySchema,
} from '../dto/internal-file-content-query.dto';
import { ArchiveOperationService } from '../services/archive-operation.service';
import { callerSignal } from '../utilities/caller-signal.utility';
import { type ArchiveOperationResult, type ArchiveState } from '../types/archive-operation.types';

/**
 * Service-to-service only (chat-service, ADR-312): what an archive is, and opening or re-packing it
 * for its owner, who is named in the request and checked by the service (404 for anyone else).
 */
@UseGuards(ServiceTokenGuard)
@Controller('internal/files')
export class FilesArchiveInternalController {
  constructor(private readonly archiveOperationService: ArchiveOperationService) {}

  @Public()
  @Get(':id/archive-state')
  async getArchiveState(
    @Param('id') fileId: string,
    @Query(new ZodValidationPipe(internalFileContentQuerySchema))
    query: InternalFileContentQueryDto,
  ): Promise<ArchiveState> {
    return this.archiveOperationService.getState(fileId, query.userId);
  }

  @Public()
  @Post(':id/archive-operation')
  @HttpCode(HttpStatus.OK)
  async runArchiveOperation(
    @Param('id') fileId: string,
    @Body(new ZodValidationPipe(archiveOperationSchema)) body: ArchiveOperationDto,
    @Res({ passthrough: true }) response: Response,
  ): Promise<ArchiveOperationResult> {
    return this.archiveOperationService.run({ ...body, fileId }, callerSignal(response));
  }
}
