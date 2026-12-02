import { HighlightErrorCode } from '@claw/shared-types';
import { Inject, Injectable, Logger } from '@nestjs/common';

import { HighlightUploadStatus } from '../../../../generated/prisma';
import { HIGHLIGHT_MEDIA_TOOL_PORT } from '../../contracts/constants/highlight-tokens.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { MediaToolPort } from '../../contracts/ports/highlight-media-tool.port';
import {
  highlightUploadDirectory,
  highlightUploadPartPath,
  highlightUploadSourcePath,
} from '../../contracts/utilities/highlight-upload-path.utility';
import { HIGHLIGHT_MEDIA_ROOT } from '../../media/constants/highlight-media.constants';
import { highlightSourceFileError } from '../../media/utilities/highlight-media-check.utility';
import { HighlightKeyedQueueService } from '../../shared/services/highlight-keyed-queue.service';
import { HighlightUploadFilesAdapter } from '../adapters/highlight-upload-files.adapter';
import { HighlightUploadRepository } from '../repositories/highlight-upload.repository';
import type { HighlightUploadLimits, HighlightUploadRow } from '../types/highlight-upload.types';
import { highlightUploadContentError } from '../utilities/highlight-upload-rules.utility';

/**
 * Checks a finished upload before anything is built on it (ADR-254). ffprobe runs through the
 * bounded media tool, whose argv always carries the protocol and format whitelists (`file` only;
 * mov, matroska, webm, mpegts, flv, wav), so a playlist, an image, an archive or a text file with a
 * video's name is refused, never followed. Then: a real MP4/MOV or Matroska/WebM container, a video
 * stream, a length the bytes can hold, the caller's plan length, height and decoder-bomb limits
 * (the same `highlightSourceFileError` ACQUIRE applies again), and the file's sha256 as the
 * source identity. A refused file is deleted at once and only its code is kept.
 */
@Injectable()
export class HighlightUploadValidatorService {
  private readonly logger = new Logger(HighlightUploadValidatorService.name);

  constructor(
    @Inject(HIGHLIGHT_MEDIA_ROOT) private readonly root: string,
    private readonly files: HighlightUploadFilesAdapter,
    private readonly repository: HighlightUploadRepository,
    private readonly queue: HighlightKeyedQueueService,
    @Inject(HIGHLIGHT_MEDIA_TOOL_PORT) private readonly tool: MediaToolPort,
  ) {}

  /** Never throws: the outcome is the row's status. */
  async validate(row: HighlightUploadRow, limits: HighlightUploadLimits): Promise<void> {
    // After every chunk write that was already running: a write cannot land in the checked file.
    await this.queue.serialize(row.id, async () => {
      try {
        const verdict = await this.check(row, limits);
        if (verdict === null) return;
        await this.reject(row.id, verdict);
      } catch (error: unknown) {
        const code =
          error instanceof HighlightError
            ? error.code
            : HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE;
        if (!(error instanceof HighlightError)) this.logger.warn(`upload ${row.id}: check failed`);
        await this.reject(row.id, code);
      }
    });
  }

  /** Null when the file passed and the row is READY. */
  private async check(
    row: HighlightUploadRow,
    limits: HighlightUploadLimits,
  ): Promise<HighlightErrorCode | null> {
    const part = highlightUploadPartPath(this.root, row.id);
    const source = highlightUploadSourcePath(this.root, row.id);
    if (part === null || source === null) return HighlightErrorCode.HIGHLIGHT_INVALID_STATE;
    const bytes = await this.files.fileBytes(part);
    if (bytes !== row.sizeBytes) return HighlightErrorCode.HIGHLIGHT_SOURCE_INCOMPLETE;
    if (row.sizeBytes > limits.maxBytes) return HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE;
    await this.files.flush(part);
    await this.files.rename(part, source);
    const info = await this.tool.probeFile(source, new AbortController().signal);
    const content =
      highlightUploadContentError(info) ??
      highlightSourceFileError(info, {
        expectedMs: info.durationMs,
        maxSeconds: limits.maxSeconds,
        maxHeight: limits.maxHeight,
      });
    if (content !== null) return content;
    const sha256 = await this.files.sha256(source);
    const ready = await this.repository.markReady(row.id, {
      durationMs: info.durationMs,
      width: info.width,
      height: info.height,
      sha256,
    });
    // Cancelled while it was checked: the file is not wanted any more.
    if (!ready) await this.removeFiles(row.id);
    return null;
  }

  private async reject(id: string, code: HighlightErrorCode): Promise<void> {
    await this.removeFiles(id);
    await this.repository.transition(
      id,
      [HighlightUploadStatus.VALIDATING],
      HighlightUploadStatus.REJECTED,
      { failureCode: code },
    );
  }

  private async removeFiles(id: string): Promise<void> {
    const directory = highlightUploadDirectory(this.root, id);
    if (directory !== null) await this.files.removeDirectory(directory);
  }
}
