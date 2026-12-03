import { HttpStatus } from '@nestjs/common';
import type { IncomingHttpHeaders } from 'node:http';
import { ScanStreamMediaClass } from '../../../common/enums/scan-stream-media-class.enum';
import { BusinessException } from '../../../common/errors/business.exception';
import {
  SCAN_PAYLOAD_TOO_LARGE_ERROR_CODE,
  SCAN_STREAM_CONTENT_TYPE,
  SCAN_STREAM_INVALID_REQUEST_ERROR_CODE,
  SCAN_STREAM_MAX_BYTES,
  SCAN_STREAM_MEDIA_CLASS_HEADER,
  SCAN_STREAM_SIZE_HEADER,
  SCAN_STREAM_SIZE_MISMATCH_ERROR_CODE,
  SCAN_STREAM_WHOLE_NUMBER,
} from '../constants/scan-stream.constants';
import type { ScanStreamParams } from '../types/scan-stream.types';

function isMediaClass(value: string): value is ScanStreamMediaClass {
  return Object.values<string>(ScanStreamMediaClass).includes(value);
}

function invalid(message: string): BusinessException {
  return new BusinessException(
    message,
    SCAN_STREAM_INVALID_REQUEST_ERROR_CODE,
    HttpStatus.BAD_REQUEST,
  );
}

/**
 * What a stream scan request promises, judged from its headers alone, before a byte of the body is read:
 * `application/octet-stream`, a `Content-Length` (a body with no length, or sent in pieces, is refused),
 * `x-scan-size` equal to it, and a media class of `video` or `audio`. Over the cap is 413. No file name is read.
 */
export function parseScanStreamHeaders(headers: IncomingHttpHeaders): ScanStreamParams {
  const contentType = (headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase();
  if (contentType !== SCAN_STREAM_CONTENT_TYPE) {
    throw invalid(`The body must be ${SCAN_STREAM_CONTENT_TYPE}`);
  }
  if (headers['transfer-encoding'] !== undefined) {
    throw invalid('The body must declare its Content-Length and not be sent in pieces');
  }
  const length = headers['content-length'];
  if (typeof length !== 'string' || !SCAN_STREAM_WHOLE_NUMBER.test(length)) {
    throw invalid('Content-Length is required');
  }
  const declared = headers['x-scan-size'];
  if (typeof declared !== 'string' || !SCAN_STREAM_WHOLE_NUMBER.test(declared)) {
    throw invalid(`${SCAN_STREAM_SIZE_HEADER} is required and must be a whole number of bytes`);
  }
  if (Number(declared) !== Number(length)) {
    throw new BusinessException(
      `${SCAN_STREAM_SIZE_HEADER} must equal Content-Length`,
      SCAN_STREAM_SIZE_MISMATCH_ERROR_CODE,
      HttpStatus.BAD_REQUEST,
    );
  }
  const declaredBytes = Number(declared);
  if (declaredBytes === 0) {
    throw invalid('The body is empty');
  }
  const mediaClass = headers['x-scan-media-class'];
  if (typeof mediaClass !== 'string' || !isMediaClass(mediaClass)) {
    throw invalid(`${SCAN_STREAM_MEDIA_CLASS_HEADER} must be video or audio`);
  }
  if (declaredBytes > SCAN_STREAM_MAX_BYTES) {
    throw new BusinessException(
      `The file is larger than ${String(SCAN_STREAM_MAX_BYTES)} bytes`,
      SCAN_PAYLOAD_TOO_LARGE_ERROR_CODE,
      HttpStatus.PAYLOAD_TOO_LARGE,
    );
  }
  return { declaredBytes, mediaClass };
}
