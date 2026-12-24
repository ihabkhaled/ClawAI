import { createReadStream } from 'node:fs';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  ANTIVIRUS_UNAVAILABLE_ERROR_CODE,
  ANTIVIRUS_UNAVAILABLE_MESSAGE,
  ANTIVIRUS_UNAVAILABLE_REASON_CODE,
  CLAMAV_STREAM_DEADLINE_MS,
  CLAMAV_STREAM_IDLE_TIMEOUT_MS,
  CLAMAV_TIMEOUT_ERROR_CODE,
} from '../../../common/constants/clamav.constants';
import { ScanStreamMediaClass } from '../../../common/enums/scan-stream-media-class.enum';
import { BusinessException } from '../../../common/errors/business.exception';
import { ClamavSocketError } from '../../../common/errors/clamav-socket.error';
import { FileSecurityRefusalException } from '../../../common/errors/file-security-refusal.exception';
import { clamErrorCode } from '../../../common/utilities/clamav-scanner.utility';
import {
  createMediaTempDir,
  mediaTempPath,
  removeMediaTempDir,
} from '../../../common/utilities/media-process.utility';
import { throwIfSecurityRefused } from '../../../common/utilities/security-verdict.utility';
import { scanStreamSlots } from '../../../common/utilities/whole-file-memory-budget.utility';
import {
  STORE_GENERATED_VIDEO_STAGED_NAME,
  STORE_GENERATED_VIDEO_TOO_LARGE_ERROR_CODE,
} from '../constants/generated-video-stream.constants';
import {
  SCAN_BUSY_ERROR_CODE,
  SCAN_STREAM_INVALID_REQUEST_ERROR_CODE,
  SCAN_STREAM_MEDIA_CLASS_HEADER,
  SCAN_STREAM_RETRY_AFTER_SECONDS,
} from '../constants/scan-stream.constants';
import type { StoreGeneratedVideoStreamQueryDto } from '../dto/store-generated-video-stream-query.dto';
import { FileSecurityManager } from '../managers/file-security.manager';
import { MAX_FILE_SIZE } from '../types/files.types';
import type { ScanStreamParams } from '../types/scan-stream.types';
import { parseScanStreamHeaders } from '../utilities/scan-stream-request.utility';
import { stageBody } from '../utilities/video-stream-staging.utility';
import { FilesService } from './files.service';

/**
 * `POST /internal/files/store-generated-video-stream` — a clip image-service made, sent as raw bytes. The same
 * promise as the base64 route (scanned before it is stored, ADR-137) with no base64 and no whole clip in memory:
 * the headers are judged first, the body is written to a private temp file as it arrives, that file is read back
 * through the media stream checks (container check, then ClamAV), and only a clean file is copied into storage by
 * the filesystem. A scanner with no verdict refuses (503 `ANTIVIRUS_UNAVAILABLE`); nothing is stored for a refused
 * clip and the temp folder is removed whatever happens. Shares the two stream-scan places, so it never queues.
 * Never logs a name or a byte.
 */
@Injectable()
export class GeneratedVideoStreamService {
  private readonly logger = new Logger(GeneratedVideoStreamService.name);

  constructor(
    private readonly security: FileSecurityManager,
    private readonly filesService: FilesService,
  ) {}

  async store(
    request: Request,
    response: Response,
    query: StoreGeneratedVideoStreamQueryDto,
  ): Promise<{ fileId: string }> {
    const params = this.judgedHeaders(request, response);
    const leave = this.enterOrRefuse(response);
    const abort = new AbortController();
    const deadline = setTimeout(() => {
      abort.abort(
        new ClamavSocketError(CLAMAV_TIMEOUT_ERROR_CODE, 'the clip store deadline passed'),
      );
    }, CLAMAV_STREAM_DEADLINE_MS);
    let directory: string | undefined;
    try {
      directory = await createMediaTempDir();
      const stagedPath = mediaTempPath(directory, STORE_GENERATED_VIDEO_STAGED_NAME);
      await stageBody(request, stagedPath, {
        declaredBytes: params.declaredBytes,
        idleMs: CLAMAV_STREAM_IDLE_TIMEOUT_MS,
        signal: abort.signal,
      });
      await this.scanStaged(stagedPath, params, abort.signal);
      const stored = await this.filesService.storeArchiveOutput({
        userId: query.userId,
        filename: query.filename,
        mimeType: query.mimeType,
        stagedPath,
        sizeBytes: params.declaredBytes,
      });
      this.logger.log(
        `store: stored ${stored.fileId} (${query.mimeType}, ${String(params.declaredBytes)} bytes)`,
      );
      return { fileId: stored.fileId };
    } catch (error: unknown) {
      if (!request.complete) {
        response.setHeader('Connection', 'close');
      }
      throw this.refusal(error);
    } finally {
      clearTimeout(deadline);
      if (directory !== undefined) {
        await removeMediaTempDir(directory);
      }
      leave();
    }
  }

  /** A place in the scan line, or a 503 that says when to come back. */
  private enterOrRefuse(response: Response): () => void {
    const leave = scanStreamSlots.tryEnter();
    if (leave !== null) {
      return leave;
    }
    response.setHeader('Connection', 'close');
    response.setHeader('Retry-After', String(SCAN_STREAM_RETRY_AFTER_SECONDS));
    this.logger.warn('store: busy, a clip store was refused');
    throw new BusinessException(
      'Too many files are being scanned right now. Please try again shortly.',
      SCAN_BUSY_ERROR_CODE,
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }

  /** Headers alone, before a byte is read: the scan route's rules, a video, and the upload's size cap. */
  private judgedHeaders(request: Request, response: Response): ScanStreamParams {
    try {
      const params = parseScanStreamHeaders(request.headers);
      if (params.mediaClass !== ScanStreamMediaClass.VIDEO) {
        throw new BusinessException(
          `${SCAN_STREAM_MEDIA_CLASS_HEADER} must be video`,
          SCAN_STREAM_INVALID_REQUEST_ERROR_CODE,
          HttpStatus.BAD_REQUEST,
        );
      }
      if (params.declaredBytes > MAX_FILE_SIZE) {
        throw new BusinessException(
          `File size ${String(params.declaredBytes)} exceeds maximum of ${String(MAX_FILE_SIZE)} bytes`,
          STORE_GENERATED_VIDEO_TOO_LARGE_ERROR_CODE,
          HttpStatus.PAYLOAD_TOO_LARGE,
        );
      }
      return params;
    } catch (error: unknown) {
      response.setHeader('Connection', 'close');
      throw error;
    }
  }

  private async scanStaged(
    stagedPath: string,
    params: ScanStreamParams,
    signal: AbortSignal,
  ): Promise<void> {
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- the staged file this request wrote itself
    const source = createReadStream(stagedPath);
    try {
      const result = await this.security.runMediaStreamChecks(source, { ...params, signal });
      throwIfSecurityRefused(result);
    } finally {
      source.destroy();
    }
  }

  /** A refusal or a bad request is answered as it is; anything else is no verdict, so the clip is refused. */
  private refusal(error: unknown): unknown {
    if (error instanceof BusinessException) {
      return error;
    }
    this.logger.error(`store: no verdict or no store (${clamErrorCode(error)})`);
    return new FileSecurityRefusalException(
      ANTIVIRUS_UNAVAILABLE_MESSAGE,
      ANTIVIRUS_UNAVAILABLE_ERROR_CODE,
      HttpStatus.SERVICE_UNAVAILABLE,
      [ANTIVIRUS_UNAVAILABLE_REASON_CODE],
    );
  }
}
