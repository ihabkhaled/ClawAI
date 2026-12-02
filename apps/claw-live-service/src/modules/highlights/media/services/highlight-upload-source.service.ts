import { HighlightErrorCode } from '@claw/shared-types';
import { Inject, Injectable, Logger } from '@nestjs/common';

import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightFileDigest } from '../../contracts/types/highlight-media.types';
import {
  highlightUploadSourcePath,
  highlightUploadWorkExtension,
} from '../../contracts/utilities/highlight-upload-path.utility';
import { HighlightMediaFilesAdapter } from '../adapters/highlight-media-files.adapter';
import { HIGHLIGHT_MEDIA_ROOT } from '../constants/highlight-media.constants';
import {
  highlightPartialPath,
  highlightPathInside,
} from '../utilities/highlight-media-path.utility';

/**
 * The worker's side of a video file the user uploaded (ADR-254). The API container wrote it under
 * `uploads/<id>/source.bin` on a volume the worker mounts read-only; this service only reads it and
 * copies it into the job's own work folder. It never writes, moves or deletes an upload (the API's
 * sweeper does that), holds no secret and opens no network.
 */
@Injectable()
export class HighlightUploadSourceService {
  private readonly logger = new Logger(HighlightUploadSourceService.name);

  constructor(
    @Inject(HIGHLIGHT_MEDIA_ROOT) private readonly root: string,
    private readonly files: HighlightMediaFilesAdapter,
  ) {}

  /** The size of the uploaded file; null when it is gone (the job read it already, or it expired). */
  async sourceBytes(uploadId: string): Promise<bigint | null> {
    return this.files.fileBytes(this.pathOf(uploadId));
  }

  /** The uploaded file's path, for probing. Throws when the upload is not on the volume. */
  async sourcePath(uploadId: string): Promise<string> {
    const path = this.pathOf(uploadId);
    if ((await this.files.fileBytes(path)) === null) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_EXPIRED);
    }
    return path;
  }

  /** `source.<ext>` where the extension follows the container, never the user's file name. */
  workName(formatName: string | null | undefined): string {
    return `source.${highlightUploadWorkExtension(formatName)}`;
  }

  /**
   * Copies the upload to `finalPath` (written as the generation's partial name, renamed once whole)
   * and returns its size and sha256. A full disk is the retried HIGHLIGHT_DISK_UNAVAILABLE; a file
   * past the cap is HIGHLIGHT_SOURCE_TOO_LARGE; a partial file never stays.
   */
  async copyInto(request: {
    uploadId: string;
    finalPath: string;
    generation: number;
    maxBytes: bigint;
    signal: AbortSignal;
    progress: (fraction: number) => void;
  }): Promise<HighlightFileDigest> {
    const from = await this.sourcePath(request.uploadId);
    const total = Number((await this.files.fileBytes(from)) ?? 1n);
    const target = highlightPathInside(this.root, request.finalPath);
    const partial = highlightPartialPath(target, request.generation);
    await this.files.removeFile(partial);
    try {
      const digest = await this.files.copyWithDigest({
        source: from,
        target: partial,
        maxBytes: request.maxBytes,
        signal: request.signal,
        onBytes: (bytes) => request.progress(Math.min(1, Number(bytes) / total)),
      });
      await this.files.rename(partial, target);
      return digest;
    } catch (error: unknown) {
      await this.files.removeFile(partial);
      throw this.copyError(error, request.signal);
    }
  }

  private copyError(error: unknown, signal: AbortSignal): unknown {
    if (signal.aborted) return error;
    if (error instanceof Error && error.message === 'HIGHLIGHT_COPY_TOO_LARGE') {
      return new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE);
    }
    if (error instanceof Error && 'code' in error && error.code === 'ENOSPC') {
      return new HighlightError(HighlightErrorCode.HIGHLIGHT_DISK_UNAVAILABLE);
    }
    this.logger.warn('an uploaded file could not be copied');
    return new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE);
  }

  private pathOf(uploadId: string): string {
    const path = highlightUploadSourcePath(this.root, uploadId);
    if (path === null) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_EXPIRED);
    return path;
  }
}
