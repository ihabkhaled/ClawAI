import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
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
import { type WorkbookCells } from '../../../common/types/sheet-rows.types';
import { type FileChunk } from '../../../generated/prisma';
import {
  type InternalFileContentQueryDto,
  internalFileContentQuerySchema,
} from '../dto/internal-file-content-query.dto';
import { type PublishCopyDto, publishCopySchema } from '../dto/publish-copy.dto';
import { type ScanFileDto, scanFileSchema } from '../dto/scan-file.dto';
import { type StoreImageDto, storeImageSchema } from '../dto/store-image.dto';
import { FileChunksRepository } from '../repositories/file-chunks.repository';
import { FilesRepository } from '../repositories/files.repository';
import { FilesService } from '../services/files.service';
import { VideoFramesService } from '../services/video-frames.service';
import { TranscriptionChunkService } from '../services/transcription-chunk.service';
import { type TranscribeChunkDto, transcribeChunkSchema } from '../dto/transcribe-chunk.dto';
import { type TranscribeChunkResult } from '../types/transcribe-chunk.types';
import { TRANSCRIBE_CALLER_TIMEOUT_HEADER } from '../constants/transcription-deadline.constants';
import { watchTranscribeCaller } from '../utilities/transcribe-caller.utility';
import { type VideoFramesDto, videoFramesSchema } from '../dto/video-frames.dto';
import {
  type StoreGeneratedAudioDto,
  storeGeneratedAudioSchema,
} from '../dto/store-generated-audio.dto';
import {
  type StoreGeneratedVideoDto,
  storeGeneratedVideoSchema,
} from '../dto/store-generated-video.dto';
import { type VideoFrame } from '../types/video-processing.types';
import type { CreateInternalFileBody, FileIngestionState } from '../types/internal-file.types';
import { type PublishedCopyResult } from '../types/published-copy.types';
import { type OwnerFileView } from '../types/owner-file-view.types';
import { type ScanFileResult } from '../types/files.types';

/**
 * Service-to-service only. `@Public()` on each route lifts the user JWT; the class-level
 * ServiceTokenGuard is the real check on every route, so a new route cannot forget it (security
 * audit 2026-11-27 moved the 15 per-route guards here).
 */
@UseGuards(ServiceTokenGuard)
@Controller('internal/files')
export class FilesInternalController {
  constructor(
    private readonly fileChunksRepository: FileChunksRepository,
    private readonly filesRepository: FilesRepository,
    private readonly filesService: FilesService,
    private readonly videoFramesService: VideoFramesService,
    private readonly transcriptionChunkService: TranscriptionChunkService,
  ) {}

  /**
   * ADR-221 — one Live Intelligence audio chunk (≤ 2 MB, ≤ 30 s) read as text
   * at the PLATFORM's cost: the existing ranked provider walk, no user wallet
   * hold. 200 with `noSpeech: true` for silence; 502 `TRANSCRIBE_CHUNK_FAILED`
   * when the walk fails; 503 `TRANSCRIBE_CHUNK_UNAVAILABLE` with no provider.
   * `x-caller-timeout-ms` is how long the caller waits: the walk ends before it.
   */
  @Public()
  @Post('transcribe-chunk')
  @HttpCode(HttpStatus.OK)
  async transcribeChunk(
    @Body(new ZodValidationPipe(transcribeChunkSchema)) body: TranscribeChunkDto,
    @Headers(TRANSCRIBE_CALLER_TIMEOUT_HEADER) callerTimeout: string | undefined,
    @Res({ passthrough: true }) response: Response,
  ): Promise<TranscribeChunkResult> {
    return this.transcriptionChunkService.transcribeChunk(
      body,
      watchTranscribeCaller(response, callerTimeout),
    );
  }

  /**
   * ADR-262 — the scan other services call before they keep or parse bytes themselves (plugin-service,
   * workspace-service). The whole upload pipeline (name, magic bytes, archive shape, ClamAV) runs and
   * NOTHING is stored: 200 `{ clean: true }`, or the upload's refusal (422 with reason codes, 503
   * ANTIVIRUS_UNAVAILABLE when only the scanner failed). At most 15 MB decoded. Service token only; nginx
   * never routes `/api/v1/internal/` to the edge (rules/68). Never logs content or names.
   */
  @Public()
  @Post('scan')
  @HttpCode(HttpStatus.OK)
  async scan(
    @Body(new ZodValidationPipe(scanFileSchema)) body: ScanFileDto,
  ): Promise<ScanFileResult> {
    return this.filesService.scanBytes(body);
  }

  @Public()
  @Get(':id/chunks')
  async getChunks(@Param('id') fileId: string): Promise<FileChunk[]> {
    return this.fileChunksRepository.findByFileId(fileId);
  }

  @Public()
  @Get(':id/content')
  async getContent(
    @Param('id') fileId: string,
    @Query(new ZodValidationPipe(internalFileContentQuerySchema))
    query: InternalFileContentQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    return this.filesService.sendFileContent(
      fileId,
      query.userId,
      { includeContent: query.includeContent !== 'false' },
      res,
    );
  }

  /** The filled cells of a workbook by address, for a planner that changes single cells. */
  @Public()
  @Get(':id/cells')
  async getCells(
    @Param('id') fileId: string,
    @Query(new ZodValidationPipe(internalFileContentQuerySchema))
    query: InternalFileContentQueryDto,
  ): Promise<WorkbookCells> {
    return this.filesService.getWorkbookCells(fileId, query.userId);
  }

  /**
   * Cheap readiness poll for the extraction pipeline.
   *
   * chat-service calls this in a bounded loop before assembling a turn, so a
   * message sent the instant an upload returns still sees the document. It
   * deliberately does not return the text: a poller should not transfer a
   * megabyte to learn a status.
   */
  @Public()
  @Get(':id/ingestion-state')
  async getIngestionState(
    @Param('id') fileId: string,
    @Query(new ZodValidationPipe(internalFileContentQuerySchema))
    query: InternalFileContentQueryDto,
  ): Promise<FileIngestionState> {
    return this.filesService.getIngestionState(fileId, query.userId);
  }

  /**
   * Batch 7 — JPEG frames of a processed video at the given timestamps, for
   * a sibling service (chat, batch 8). Service-token guarded; the owner is
   * named in the body and checked by the service (404 for anyone else).
   * Frames are never persisted — extracted per request, cached briefly.
   */
  @Public()
  @Post(':id/video-frames')
  @HttpCode(HttpStatus.OK)
  async getVideoFrames(
    @Param('id') fileId: string,
    @Body(new ZodValidationPipe(videoFramesSchema)) body: VideoFramesDto,
  ): Promise<VideoFrame[]> {
    return this.videoFramesService.getFrames(fileId, body);
  }

  @Public()
  @Get('download/:id')
  async download(@Param('id') id: string, @Res() res: Response): Promise<void> {
    return this.filesService.downloadFilePublic(id, res);
  }

  @Public()
  @Post('store-image')
  async storeImage(
    @Body(new ZodValidationPipe(storeImageSchema)) body: StoreImageDto,
  ): Promise<{ fileId: string }> {
    return this.filesService.storeImage(body);
  }

  /**
   * Batch 9 — audio chat-service synthesised for a reply's owner ("Read
   * aloud"). Stored COMPLETED with no extraction/transcription job; the
   * owner is named in the body and downloads follow file ownership.
   */
  @Public()
  @Post('store-generated-audio')
  @HttpCode(HttpStatus.CREATED)
  async storeGeneratedAudio(
    @Body(new ZodValidationPipe(storeGeneratedAudioSchema)) body: StoreGeneratedAudioDto,
  ): Promise<{ fileId: string }> {
    return this.filesService.storeGeneratedAudio(body);
  }

  /**
   * ADR-137 — a clip image-service generated for its owner (Veo, Grok Imagine
   * Video). Stored COMPLETED with no extraction job; the owner is named in the
   * body and downloads follow file ownership.
   */
  @Public()
  @Post('store-generated-video')
  @HttpCode(HttpStatus.CREATED)
  async storeGeneratedVideo(
    @Body(new ZodValidationPipe(storeGeneratedVideoSchema)) body: StoreGeneratedVideoDto,
  ): Promise<{ fileId: string }> {
    return this.filesService.storeGeneratedVideo(body);
  }

  /**
   * Stream 22 — internal upload endpoint used by claw-workspace-service to
   * persist Gmail attachments. Auth via service-token shared secret. Runs the
   * full FileSecurityManager pipeline (ClamAV + magic bytes + extension blocklist).
   */
  @Public()
  @Post('upload-internal')
  @HttpCode(HttpStatus.CREATED)
  async uploadInternal(@Body() body: CreateInternalFileBody): Promise<{ fileId: string }> {
    const file = await this.filesService.createInternalFile(body);
    return { fileId: file.id };
  }

  /**
   * Stream 22 — internal download endpoint used by claw-workspace-service's
   * attachment download proxy. Service-token guarded.
   */
  @Public()
  @Get('download-internal/:id')
  async downloadInternal(@Param('id') id: string, @Res() res: Response): Promise<void> {
    return this.filesService.downloadFilePublic(id, res);
  }

  /**
   * Copies a file into a permanent, share-owned duplicate.
   *
   * chat-service calls this when a conversation carrying images is published.
   * It receives an id, never bytes — the copy happens inside the service that
   * owns storage. Returns 204 with no body when the source is missing, not the
   * share owner's, not an image, or too large: one skipped picture is a better outcome than a refused
   * publish. See docs/13-adr/adr-075-public-share-assets.md.
   */
  @Public()
  @Post('publish-copy')
  @HttpCode(HttpStatus.OK)
  async publishCopy(
    @Body(new ZodValidationPipe(publishCopySchema)) body: PublishCopyDto,
  ): Promise<PublishedCopyResult | null> {
    return this.filesService.createPublishedCopy(body.sourceFileId, body.ownerUserId);
  }

  /**
   * Deletes a share-owned copy.
   *
   * This is how revocation reaches the bytes: the copy has no retention expiry,
   * so nothing else will ever reap it.
   */
  @Public()
  @Delete('published-copy/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deletePublishedCopy(@Param('id') id: string): Promise<void> {
    return this.filesService.deletePublishedCopy(id);
  }

  /**
   * Deletes a user's stored file on behalf of a sibling service. The owner is
   * still checked (deleteFile validates it), so a service can only remove a
   * file for the user it names. file-generation uses this to expire generated
   * files after an hour (ADR-104).
   */
  @Public()
  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteInternal(
    @Param('id') id: string,
    @Query(new ZodValidationPipe(internalFileContentQuerySchema))
    query: InternalFileContentQueryDto,
  ): Promise<void> {
    await this.filesService.deleteFile(id, query.userId);
  }

  @Public()
  @Get('metadata-internal/:id')
  async metadataInternal(@Param('id') id: string): Promise<OwnerFileView | null> {
    // Metadata only: its callers read the name, type, size and owner.
    return this.filesRepository.findById(id, { metadataOnly: true });
  }
}
