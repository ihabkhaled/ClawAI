import { Injectable, Logger } from '@nestjs/common';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';

import { AppConfig } from '../../../app/config/app.config';
import { FileScanVerdict } from '../../../common/enums/file-scan-verdict.enum';
import { isPlainRecord } from '../../../common/utilities/is-plain-record.utility';
import {
  FILE_SCAN_OK_STATUS,
  FILE_SCAN_PATH,
  FILE_SCAN_REJECTED_STATUS,
  FILE_SCAN_TIMEOUT_MS,
  FILE_SCAN_TOO_LARGE_STATUS,
} from '../constants/file-scan.constants';
import type { FileScanInput } from '../types/file-scan.types';

/**
 * Asks file-service to run its whole upload security pipeline (ClamAV, magic bytes, extension blocklist,
 * zip-bomb check) over bytes a user handed us, storing nothing. file-service is one of our own services, so
 * the URL goes through the shared URL guard with the declared host and the service token; a user-named host
 * never goes through it. It calls `fetch` itself (like the quota client) rather than the shared
 * `httpRequest`, which logs one line per call (up to 150 for a GitHub preview) and the parse error text.
 *
 * Fail closed, by construction: only an explicit 200 `{ clean: true }` is CLEAN. A 422 (whatever its body), a
 * 413 or `clean: false` is REJECTED, a verdict on the bytes. Every other answer, a timeout, a refused
 * connection or an unreadable body is UNAVAILABLE, which callers also refuse. Quiet on success; never logs
 * the file name, the bytes or the error text.
 */
@Injectable()
export class FileScanClient {
  private readonly logger = new Logger(FileScanClient.name);

  async scan(input: FileScanInput): Promise<FileScanVerdict> {
    try {
      const { FILE_SERVICE_URL, INTER_SERVICE_AUTH_TOKEN } = AppConfig.get();
      const url = assertSafeRequestUrl(
        `${FILE_SERVICE_URL}${FILE_SCAN_PATH}`,
        declaredHost(FILE_SERVICE_URL),
      );
      const response = await fetch(url.href, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Service ${INTER_SERVICE_AUTH_TOKEN}`,
        },
        body: JSON.stringify({
          filename: input.filename,
          mimeType: input.mimeType,
          contentBase64: input.content.toString('base64'),
        }),
        signal: AbortSignal.timeout(FILE_SCAN_TIMEOUT_MS),
        // A service call is never legitimately redirected; following one would carry the token elsewhere.
        redirect: 'error',
      });
      return await this.readVerdict(response);
    } catch {
      this.logger.warn('scan: file-service could not be reached; the bytes are refused');
      return FileScanVerdict.UNAVAILABLE;
    }
  }

  private async readVerdict(response: Response): Promise<FileScanVerdict> {
    if (
      response.status === FILE_SCAN_REJECTED_STATUS ||
      response.status === FILE_SCAN_TOO_LARGE_STATUS
    ) {
      return FileScanVerdict.REJECTED;
    }
    if (response.status === FILE_SCAN_OK_STATUS) {
      const data: unknown = await response.json().catch(() => null);
      if (isPlainRecord(data) && data['clean'] === true) return FileScanVerdict.CLEAN;
      if (isPlainRecord(data) && data['clean'] === false) return FileScanVerdict.REJECTED;
    }
    this.logger.warn(
      `scan: file-service gave no verdict (status ${String(response.status)}); refused`,
    );
    return FileScanVerdict.UNAVAILABLE;
  }
}
