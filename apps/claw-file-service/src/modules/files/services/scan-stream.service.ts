import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import {
  ANTIVIRUS_UNAVAILABLE_ERROR_CODE,
  ANTIVIRUS_UNAVAILABLE_MESSAGE,
  ANTIVIRUS_UNAVAILABLE_REASON_CODE,
  CLAMAV_STREAM_DEADLINE_MS,
  CLAMAV_STREAM_IDLE_TIMEOUT_MS,
  CLAMAV_STREAM_SHORT_ERROR_CODE,
  CLAMAV_STREAM_SOURCE_CLOSED_ERROR_CODE,
  CLAMAV_STREAM_TOO_LARGE_ERROR_CODE,
  CLAMAV_TIMEOUT_ERROR_CODE,
} from '../../../common/constants/clamav.constants';
import { BusinessException } from '../../../common/errors/business.exception';
import { ClamavSocketError } from '../../../common/errors/clamav-socket.error';
import { FileSecurityRefusalException } from '../../../common/errors/file-security-refusal.exception';
import { clamErrorCode } from '../../../common/utilities/clamav-scanner.utility';
import { drainRequestBody } from '../../../common/utilities/request-drain.utility';
import { throwIfSecurityRefused } from '../../../common/utilities/security-verdict.utility';
import { scanStreamSlots } from '../../../common/utilities/whole-file-memory-budget.utility';
import {
  SCAN_BUSY_ERROR_CODE,
  SCAN_PAYLOAD_TOO_LARGE_ERROR_CODE,
  SCAN_STREAM_INVALID_REQUEST_ERROR_CODE,
  SCAN_STREAM_MAX_BYTES,
  SCAN_STREAM_RETRY_AFTER_SECONDS,
  SCAN_STREAM_SIZE_MISMATCH_ERROR_CODE,
} from '../constants/scan-stream.constants';
import { FileSecurityManager } from '../managers/file-security.manager';
import type { ScanFileResult } from '../types/files.types';
import { parseScanStreamHeaders } from '../utilities/scan-stream-request.utility';

/**
 * ADR-262 addendum — `POST /internal/files/scan-stream`. A recording too big for the base64 scan route
 * (15 MB) is piped to clamd as it arrives. Nothing is stored and nothing is held whole.
 *
 * Order: the headers (400 / 413, before a byte is read), a place among at most two (503 `SCAN_BUSY`, never a
 * queue), then the checks of `FileSecurityManager.runMediaStreamChecks` under one deadline that also ends when
 * the sender leaves. The verdict becomes the upload's refusal through `throwIfSecurityRefused`. No retry: a
 * stream cannot be replayed, so a scanner with no verdict is 503 `ANTIVIRUS_UNAVAILABLE` and the caller sends the
 * file again. Never logs a name, a byte or a signature name.
 */
@Injectable()
export class ScanStreamService {
  private readonly logger = new Logger(ScanStreamService.name);

  constructor(private readonly security: FileSecurityManager) {}

  async scan(request: Request, response: Response): Promise<ScanFileResult> {
    let params;
    try {
      params = parseScanStreamHeaders(request.headers);
    } catch (error: unknown) {
      // Nothing was read, and a body that lied about its size must not be read to be thrown away.
      response.setHeader('Connection', 'close');
      throw error;
    }
    const leave = scanStreamSlots.tryEnter();
    if (leave === null) {
      response.setHeader('Connection', 'close');
      response.setHeader('Retry-After', String(SCAN_STREAM_RETRY_AFTER_SECONDS));
      this.logger.warn('scan: busy, a stream scan was refused');
      throw new BusinessException(
        'Too many files are being scanned right now. Please try again shortly.',
        SCAN_BUSY_ERROR_CODE,
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    const abort = new AbortController();
    const deadline = setTimeout(() => {
      abort.abort(
        new ClamavSocketError(CLAMAV_TIMEOUT_ERROR_CODE, 'the stream scan deadline passed'),
      );
    }, CLAMAV_STREAM_DEADLINE_MS);
    // The sender left before its answer was written: end the clamd exchange now.
    const onClose = (): void => {
      if (!response.writableFinished) {
        abort.abort(
          new ClamavSocketError(CLAMAV_STREAM_SOURCE_CLOSED_ERROR_CODE, 'the sender left'),
        );
      }
    };
    response.once('close', onClose);
    try {
      const result = await this.security.runMediaStreamChecks(request, {
        ...params,
        signal: abort.signal,
      });
      throwIfSecurityRefused(result);
      return { clean: true };
    } catch (error: unknown) {
      throw this.refusal(error, request, response);
    } finally {
      clearTimeout(deadline);
      response.off('close', onClose);
      leave();
    }
  }

  /**
   * The error to answer with. A verdict that refuses the file (422) is the one answer the caller must be able to
   * read, so the rest of the body is read and thrown away (at most the declared size, which the cap bounds) and
   * the answer arrives whole. Every other answer closes the connection when the body is unread: a transport error
   * while sending is retryable like the 503 it replaces.
   */
  private refusal(error: unknown, request: Request, response: Response): unknown {
    const verdictRefusal =
      error instanceof FileSecurityRefusalException &&
      error.getStatus() === Number(HttpStatus.UNPROCESSABLE_ENTITY);
    if (!request.complete) {
      if (verdictRefusal) {
        void drainRequestBody(request, CLAMAV_STREAM_IDLE_TIMEOUT_MS);
      } else {
        response.setHeader('Connection', 'close');
      }
    }
    if (error instanceof FileSecurityRefusalException || error instanceof BusinessException) {
      return error;
    }
    const code = clamErrorCode(error);
    if (code === CLAMAV_STREAM_TOO_LARGE_ERROR_CODE) {
      return new BusinessException(
        `The body is larger than the ${String(SCAN_STREAM_MAX_BYTES)} bytes or the size it declared`,
        SCAN_PAYLOAD_TOO_LARGE_ERROR_CODE,
        HttpStatus.PAYLOAD_TOO_LARGE,
      );
    }
    if (code === CLAMAV_STREAM_SHORT_ERROR_CODE) {
      return new BusinessException(
        'The body is shorter than the size it declared',
        SCAN_STREAM_SIZE_MISMATCH_ERROR_CODE,
        HttpStatus.BAD_REQUEST,
      );
    }
    if (code === CLAMAV_STREAM_SOURCE_CLOSED_ERROR_CODE) {
      this.logger.log('scan: the sender left before the end of the body');
      return new BusinessException(
        'The upload ended before the whole body arrived',
        SCAN_STREAM_INVALID_REQUEST_ERROR_CODE,
        HttpStatus.BAD_REQUEST,
      );
    }
    // The deadline, a sender that stalled, anything unforeseen: no verdict, so fail closed and let the caller retry.
    this.logger.error(`scan: no verdict for a stream (${code})`);
    return new FileSecurityRefusalException(
      ANTIVIRUS_UNAVAILABLE_MESSAGE,
      ANTIVIRUS_UNAVAILABLE_ERROR_CODE,
      HttpStatus.SERVICE_UNAVAILABLE,
      [ANTIVIRUS_UNAVAILABLE_REASON_CODE],
    );
  }
}
