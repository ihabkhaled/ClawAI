import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { type Response } from 'express';
import { Permission } from '@claw/shared-types';
import { RequirePermissions } from '@claw/shared-entitlements';
import { ZodValidationPipe } from '../../../app/pipes/zod-validation.pipe';
import { CurrentUser } from '../../../app/decorators/current-user.decorator';
import { type AuthenticatedUser, type PaginatedResult } from '../../../common/types';
import { FilesService } from '../services/files.service';
import { VideoCancellationService } from '../services/video-cancellation.service';
import { type VideoCancelResult } from '../types/video-processing.types';
import { type UploadFileDto, uploadFileSchema } from '../dto/upload-file.dto';
import { type ListFilesQueryDto, listFilesQuerySchema } from '../dto/list-files-query.dto';
import { type FileListRow } from '../types/archive-entries.types';
import { type ChunkPreview, type OwnerFileView } from '../types/owner-file-view.types';
import {
  type ChunkedUploadAbortResult,
  type ChunkedUploadStatus,
} from '../types/chunked-upload.types';
import {
  type ChunkIndexParamDto,
  chunkIndexParamSchema,
  type CompleteChunkedUploadDto,
  completeChunkedUploadSchema,
  type InitChunkedUploadDto,
  initChunkedUploadSchema,
  type UploadChunkDto,
  uploadChunkSchema,
  type UploadIdParamDto,
  uploadIdParamSchema,
} from '../dto/chunked-upload.dto';
import { type ExtractTextDto, extractTextSchema } from '../dto/extract-text.dto';
import { type ExtractedTextResult } from '../types/files.types';
import { type TranscribeTextDto, transcribeTextSchema } from '../dto/transcribe-text.dto';
import { TranscriptionReadService } from '../services/transcription-read.service';
import { type TranscribeReadResult } from '../types/transcribe-read.types';

// Slice C backend 3 — all user-facing file endpoints require FILES_USE.
// Internal service-to-service routes live in FilesInternalController and stay
// guarded by ServiceTokenGuard (no plan/permission gate there).
@Controller('files')
@RequirePermissions(Permission.FILES_USE)
export class FilesController {
  constructor(
    private readonly filesService: FilesService,
    private readonly videoCancellationService: VideoCancellationService,
    private readonly transcriptionReadService: TranscriptionReadService,
  ) {}

  @Post('upload')
  async upload(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(uploadFileSchema)) dto: UploadFileDto,
  ): Promise<OwnerFileView> {
    return this.filesService.uploadFile(user.id, dto);
  }

  // Chunked upload — for files above the composer's single-shot threshold
  // (recordings, mainly). See ChunkedUploadManager for the on-disk session
  // format and rules/48's "no infinite retry" for why the client, not this
  // endpoint, owns the retry/backoff loop.
  @Post('upload/chunked/init')
  initChunkedUpload(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(initChunkedUploadSchema)) dto: InitChunkedUploadDto,
  ): ChunkedUploadStatus {
    return this.filesService.initChunkedUpload(user.id, dto);
  }

  @Post('upload/chunked/:uploadId/chunks/:index')
  uploadChunk(
    @CurrentUser() user: AuthenticatedUser,
    @Param(new ZodValidationPipe(chunkIndexParamSchema)) params: ChunkIndexParamDto,
    @Body(new ZodValidationPipe(uploadChunkSchema)) dto: UploadChunkDto,
  ): ChunkedUploadStatus {
    return this.filesService.uploadChunk(user.id, params.uploadId, params.index, dto.content);
  }

  @Get('upload/chunked/:uploadId/status')
  getChunkedUploadStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param(new ZodValidationPipe(uploadIdParamSchema)) params: UploadIdParamDto,
  ): ChunkedUploadStatus {
    return this.filesService.getChunkedUploadStatus(user.id, params.uploadId);
  }

  @Post('upload/chunked/:uploadId/complete')
  async completeChunkedUpload(
    @CurrentUser() user: AuthenticatedUser,
    @Param(new ZodValidationPipe(uploadIdParamSchema)) params: UploadIdParamDto,
    @Body(new ZodValidationPipe(completeChunkedUploadSchema)) body: CompleteChunkedUploadDto,
  ): Promise<OwnerFileView> {
    return this.filesService.completeChunkedUpload(user.id, params.uploadId, body);
  }

  // The client aborts an in-progress chunked upload (the user removed the
  // file or cancelled). 200 either way — `aborted: false` for a session that
  // is gone or not this user's — so a repeated abort never errors.
  @Delete('upload/chunked/:uploadId')
  @HttpCode(HttpStatus.OK)
  abortChunkedUpload(
    @CurrentUser() user: AuthenticatedUser,
    @Param(new ZodValidationPipe(uploadIdParamSchema)) params: UploadIdParamDto,
  ): ChunkedUploadAbortResult {
    return this.filesService.abortChunkedUpload(user.id, params.uploadId);
  }

  /**
   * Text from bytes the caller sends, without keeping them.
   *
   * Separate from `upload` because it is not one: the coding agent reads a PDF
   * that is already in the user's workspace, and an upload would put a copy of
   * a repository file in their file list and their storage. Nothing is
   * persisted here.
   */
  @Post('extract-text')
  async extractText(
    @Body(new ZodValidationPipe(extractTextSchema)) dto: ExtractTextDto,
  ): Promise<ExtractedTextResult> {
    return this.filesService.extractText(dto);
  }

  /**
   * Audio or video read as text: BILLED to the caller (PAYG surface
   * TRANSCRIPTION_READ), authenticated, nothing persisted, no event published.
   * Unlike `extract-text` this spends money, so it needs the caller's id.
   */
  @Post('transcribe-text')
  @HttpCode(HttpStatus.OK)
  async transcribeText(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(transcribeTextSchema)) dto: TranscribeTextDto,
  ): Promise<TranscribeReadResult> {
    return this.transcriptionReadService.transcribeText(user.id, dto);
  }

  @Get()
  async findAll(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(listFilesQuerySchema)) query: ListFilesQueryDto,
  ): Promise<PaginatedResult<FileListRow>> {
    return this.filesService.getFiles(user.id, query);
  }

  @Get(':id')
  async findOne(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<OwnerFileView> {
    return this.filesService.getFile(id, user.id);
  }

  // Pack section 72 — the owner cancels a video still processing. 200 with
  // `cancelled: false` when there is nothing to cancel (idempotent); a
  // stranger's id is the same 404 as a missing one.
  @Post(':id/processing/cancel')
  @HttpCode(HttpStatus.OK)
  async cancelProcessing(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<VideoCancelResult> {
    return this.videoCancellationService.cancelProcessing(id, user.id);
  }

  @Delete(':id')
  async remove(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<OwnerFileView> {
    return this.filesService.deleteFile(id, user.id);
  }

  @Get('download/:id')
  async download(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Res() res: Response,
  ): Promise<void> {
    return this.filesService.downloadFile(id, user.id, res);
  }

  @Get(':id/chunks')
  async getChunks(
    @Param('id') id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<ChunkPreview[]> {
    return this.filesService.getChunks(id, user.id);
  }
}
