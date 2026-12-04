import { constants } from 'node:fs';
import { type FileHandle, open } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';

import { Injectable, Logger } from '@nestjs/common';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';

import { AppConfig } from '../../../app/config/app.config';
import {
  FILE_SCAN_BAD_REQUEST_STATUS,
  FILE_SCAN_OK_STATUS,
  FILE_SCAN_PATH,
  FILE_SCAN_REJECTED_STATUS,
  FILE_SCAN_STREAM_ANSWER_MAX_BYTES,
  FILE_SCAN_STREAM_CLASS_HEADER,
  FILE_SCAN_STREAM_CONTENT_TYPE,
  FILE_SCAN_STREAM_DEADLINE_MS,
  FILE_SCAN_STREAM_IDLE_MS,
  FILE_SCAN_STREAM_PATH,
  FILE_SCAN_STREAM_SIZE_HEADER,
  FILE_SCAN_TIMEOUT_MS,
  FILE_SCAN_TOO_LARGE_STATUS,
  FILE_SCAN_WARN_INTERVAL_MS,
} from '../constants/file-scan.constants';
import type { FileScanMediaClass } from '../enums/file-scan-media-class.enum';
import { FileScanVerdict } from '../enums/file-scan-verdict.enum';
import type { FileScanDeclaration } from '../types/file-scan.types';

/**
 * file-service `POST /api/v1/internal/files/scan` (Service auth): the whole security pipeline over bytes that are
 * stored nowhere. `200 { clean: true }` is the only pass. 422 (a check failed, infected included) is a refusal.
 * Everything else is NO verdict, never a pass: 503 (the scanner is the one failing check), any other status, a
 * 200 that is not exactly `{ clean: true | false }`, a network error, a timeout. One try, 15 s: the callers are a
 * live path, and each decides whether to retry later. Nothing but a category is logged: no name, no link, no
 * reason code of file-service's checks, no host.
 */
@Injectable()
export class FileScanClient {
  private readonly logger = new Logger(FileScanClient.name);
  private lastWarnAt = 0;

  async scan(bytes: Buffer, declaration: FileScanDeclaration): Promise<FileScanVerdict> {
    const app = AppConfig.get();
    const url = `${app.FILE_SERVICE_URL}${FILE_SCAN_PATH}`;
    assertSafeRequestUrl(url, declaredHost(app.FILE_SERVICE_URL));
    try {
      const response = await fetch(url, {
        method: 'POST',
        redirect: 'error',
        headers: {
          'content-type': 'application/json',
          Authorization: `Service ${app.INTER_SERVICE_AUTH_TOKEN}`,
        },
        body: JSON.stringify({
          filename: declaration.filename,
          mimeType: declaration.mimeType,
          contentBase64: bytes.toString('base64'),
        }),
        signal: AbortSignal.timeout(FILE_SCAN_TIMEOUT_MS),
      });
      if (
        response.status === FILE_SCAN_REJECTED_STATUS ||
        response.status === FILE_SCAN_TOO_LARGE_STATUS
      ) {
        return FileScanVerdict.REJECTED;
      }
      if (!response.ok) return this.noVerdict(`status ${String(response.status)}`);
      const body: unknown = await response.json().catch(() => null);
      const clean =
        typeof body === 'object' && body !== null && 'clean' in body ? body.clean : undefined;
      if (clean === true) return FileScanVerdict.CLEAN;
      if (clean === false) return FileScanVerdict.REJECTED;
      return this.noVerdict('unreadable answer');
    } catch {
      return this.noVerdict('no answer');
    }
  }

  /**
   * file-service `POST /api/v1/internal/files/scan-stream`: the file is streamed from the disk (never read into memory)
   * with its Content-Length and the same `x-scan-size`, as `application/octet-stream`, never chunked, with no name.
   * Only `200 { clean: true }` is CLEAN. 422, 413 and 400 are refusals (a stream cannot be replayed and a 400 is a
   * bug of ours: never retried); 503 (`SCAN_BUSY`, `ANTIVIRUS_UNAVAILABLE`) and everything else, a socket that breaks
   * while the file is being sent after an early answer included, is NO verdict. The answer that arrived first wins:
   * an early 503 followed by a reset is a 503. One try, a 10 minute deadline and 60 s idle while sending (never while
   * the verdict is awaited); no replay on our side.
   */
  async streamScan(path: string, mediaClass: FileScanMediaClass): Promise<FileScanVerdict> {
    const app = AppConfig.get();
    const url = assertSafeRequestUrl(
      `${app.FILE_SERVICE_URL}${FILE_SCAN_STREAM_PATH}`,
      declaredHost(app.FILE_SERVICE_URL),
    );
    let handle: FileHandle | undefined;
    try {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- the run's own temp directory, no link followed
      handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      const stats = await handle.stat();
      return !stats.isFile() || stats.size === 0
        ? this.noVerdict('no file')
        : await this.send(url, handle, stats.size, mediaClass);
    } catch {
      return this.noVerdict('no answer');
    } finally {
      await handle?.close().catch(() => null);
    }
  }

  private send(
    url: URL,
    handle: FileHandle,
    size: number,
    mediaClass: FileScanMediaClass,
  ): Promise<FileScanVerdict> {
    const app = AppConfig.get();
    return new Promise<FileScanVerdict>((resolve) => {
      let settled = false;
      let status: number | null = null;
      let answer = '';
      let sent = 0;
      const source = handle.createReadStream({ start: 0, end: size - 1, autoClose: false });
      const transport = url.protocol === 'https:' ? httpsRequest : httpRequest;
      const request = transport(url, {
        method: 'POST',
        agent: false,
        timeout: FILE_SCAN_STREAM_IDLE_MS,
        headers: {
          'content-type': FILE_SCAN_STREAM_CONTENT_TYPE,
          'content-length': String(size),
          [FILE_SCAN_STREAM_SIZE_HEADER]: String(size),
          [FILE_SCAN_STREAM_CLASS_HEADER]: mediaClass,
          Authorization: `Service ${app.INTER_SERVICE_AUTH_TOKEN}`,
        },
      });
      const deadline = setTimeout(() => {
        finish(this.noVerdict('deadline'));
      }, FILE_SCAN_STREAM_DEADLINE_MS);
      const finish = (verdict: FileScanVerdict): void => {
        if (settled) return;
        settled = true;
        clearTimeout(deadline);
        source.destroy();
        request.destroy();
        resolve(verdict);
      };
      // The answer that arrived decides, whatever happens to the connection afterwards.
      const decided = (): FileScanVerdict =>
        status === null ? this.noVerdict('no answer') : this.verdictOfStream(status, answer);
      request.on('response', (response) => {
        status = response.statusCode ?? 0;
        response.on('data', (chunk: Buffer) => {
          if (answer.length < FILE_SCAN_STREAM_ANSWER_MAX_BYTES) answer += chunk.toString('utf8');
        });
        response.on('end', () => {
          finish(decided());
        });
        response.on('error', () => {
          finish(decided());
        });
      });
      request.on('timeout', () => {
        finish(status === null ? this.noVerdict('idle') : decided());
      });
      request.on('error', () => {
        finish(decided());
      });
      source.on('data', (chunk) => {
        sent += chunk.length;
      });
      source.on('end', () => {
        // A file that shrank while it was sent is not the file that was declared: no verdict, never a pass.
        if (sent !== size) finish(this.noVerdict('file changed'));
      });
      source.on('error', () => {
        finish(this.noVerdict('file unreadable'));
      });
      // Every byte is handed over: file-service says nothing while the scanner works, so silence is no fault any
      // more. The idle limit goes off; the deadline above still bounds the wait for the verdict.
      request.on('finish', () => {
        request.setTimeout(0);
      });
      source.pipe(request);
    });
  }

  private verdictOfStream(status: number, text: string): FileScanVerdict {
    if (
      status === FILE_SCAN_REJECTED_STATUS ||
      status === FILE_SCAN_TOO_LARGE_STATUS ||
      status === FILE_SCAN_BAD_REQUEST_STATUS
    ) {
      return FileScanVerdict.REJECTED;
    }
    if (status !== FILE_SCAN_OK_STATUS) return this.noVerdict(`status ${String(status)}`);
    let body: unknown = null;
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
    const clean =
      typeof body === 'object' && body !== null && 'clean' in body ? body.clean : undefined;
    if (clean === true) return FileScanVerdict.CLEAN;
    if (clean === false) return FileScanVerdict.REJECTED;
    return this.noVerdict('unreadable answer');
  }

  private noVerdict(category: string): FileScanVerdict {
    const now = Date.now();
    if (now - this.lastWarnAt >= FILE_SCAN_WARN_INTERVAL_MS) {
      this.lastWarnAt = now;
      this.logger.warn(`the file scan gave no verdict (${category}): the bytes are refused`);
    }
    return FileScanVerdict.UNAVAILABLE;
  }
}
