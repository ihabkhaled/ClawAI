import { Logger } from '@nestjs/common';

import { AppConfig } from '../../app/config/app.config';
import {
  FILE_SCAN_OK_STATUS,
  FILE_SCAN_PATH,
  FILE_SCAN_REJECTED_STATUS,
  FILE_SCAN_TIMEOUT_MS,
  FILE_SCAN_TOO_LARGE_STATUS,
} from '../constants/file-scan-client.constants';
import { FileScanVerdict } from '../enums/file-scan-verdict.enum';
import type { ScanBytesInput } from '../types/file-scan-client.types';
import { guardedFetch } from './guarded-fetch.utility';

const logger = new Logger('FileScanClient');

/**
 * Asks file-service to run its whole upload security pipeline (ClamAV, magic bytes, extension blocklist,
 * zip-bomb check) over bytes a user handed us, storing nothing. Same service-token door as `uploadInternal`.
 *
 * Fail closed, by construction: only an explicit 200 `{ clean: true }` is CLEAN. A 422 (or `clean: false`) is
 * REJECTED, a verdict on the bytes. Every other answer, a timeout, a refused connection or an unreadable
 * body is UNAVAILABLE, which callers also refuse. Never throws, and never logs the file name, the bytes or
 * the error text (the text can name an internal address).
 */
export async function scanBytesInternal(input: ScanBytesInput): Promise<FileScanVerdict> {
  try {
    const config = AppConfig.get();
    const response = await guardedFetch(
      config.FILE_SERVICE_URL,
      `${config.FILE_SERVICE_URL}${FILE_SCAN_PATH}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Service ${config.INTER_SERVICE_AUTH_TOKEN}`,
        },
        body: JSON.stringify({
          filename: input.filename,
          mimeType: input.mimeType,
          contentBase64: input.content.toString('base64'),
        }),
        signal: AbortSignal.timeout(FILE_SCAN_TIMEOUT_MS),
      },
    );
    if (
      response.status === FILE_SCAN_REJECTED_STATUS ||
      response.status === FILE_SCAN_TOO_LARGE_STATUS
    ) {
      return FileScanVerdict.REJECTED;
    }
    if (response.status === FILE_SCAN_OK_STATUS) {
      const body = (await response.json().catch(() => null)) as { clean?: unknown } | null;
      if (body?.clean === true) return FileScanVerdict.CLEAN;
      if (body?.clean === false) return FileScanVerdict.REJECTED;
    }
    logger.warn(
      `scanBytesInternal: file-service gave no verdict (status ${String(response.status)})`,
    );
  } catch {
    logger.warn('scanBytesInternal: file-service could not be reached; the bytes are refused');
  }
  return FileScanVerdict.UNAVAILABLE;
}
