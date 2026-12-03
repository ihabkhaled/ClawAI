import * as fs from 'node:fs';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Logger } from '@nestjs/common';
import { request } from 'undici';
import { BinaryInstallErrorCode } from '../enums/binary-install-error-code.enum';
import { BinaryInstallError } from '../errors/binary-install.error';
import { type PinnedDownloadOptions } from '../types/pinned-download-options.type';

const logger = new Logger('BinaryDownload');
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/** Only https, only an allowed host, no credentials, default port. Never echoes the URL (it may carry a signed token). */
function assertAllowedUrl(raw: string, allowedHosts: readonly string[]): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new BinaryInstallError(
      'Binary download URL is not valid',
      BinaryInstallErrorCode.DOWNLOAD_HOST_NOT_ALLOWED,
    );
  }
  const allowed =
    url.protocol === 'https:' &&
    allowedHosts.includes(url.hostname.toLowerCase()) &&
    url.username === '' &&
    url.password === '' &&
    (url.port === '' || url.port === '443');
  if (!allowed) {
    throw new BinaryInstallError(
      `Binary download refused: ${url.protocol}//${url.hostname} is not an allowed release host`,
      BinaryInstallErrorCode.DOWNLOAD_HOST_NOT_ALLOWED,
    );
  }
  return url.toString();
}

/** Resolves a Location header against the current URL; one that cannot be parsed is a typed refusal, never a raw TypeError. */
function resolveRedirect(location: string, base: string): string {
  try {
    return new URL(location, base).toString();
  } catch {
    throw new BinaryInstallError(
      'Binary download refused: redirect location is not a valid URL',
      BinaryInstallErrorCode.DOWNLOAD_HOST_NOT_ALLOWED,
    );
  }
}

function capBytes(maxBytes: number): Transform {
  let seen = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, callback): void {
      seen += chunk.length;
      if (seen > maxBytes) {
        callback(tooLarge(maxBytes));
        return;
      }
      callback(null, chunk);
    },
  });
}

function tooLarge(maxBytes: number): BinaryInstallError {
  return new BinaryInstallError(
    `Binary download refused: larger than ${String(maxBytes)} bytes`,
    BinaryInstallErrorCode.DOWNLOAD_TOO_LARGE,
  );
}

/**
 * Downloads a pinned release archive. Every hop (the first URL and each redirect) must be https on an
 * allowed host, redirects are bounded, and the body is capped by announced and by streamed size.
 * The caller verifies the SHA-256 afterwards; nothing here makes the file trusted.
 */
export async function downloadPinnedArchive(
  url: string,
  destPath: string,
  options: PinnedDownloadOptions,
): Promise<void> {
  let current = assertAllowedUrl(url, options.allowedHosts);
  for (let hop = 0; ; hop += 1) {
    const response = await request(current, {
      method: 'GET',
      headersTimeout: options.headersTimeoutMs,
      bodyTimeout: options.bodyTimeoutMs,
    });
    if (REDIRECT_STATUSES.has(response.statusCode)) {
      response.body.destroy();
      if (hop >= options.maxRedirects) {
        throw new BinaryInstallError(
          'Binary download refused: too many redirects',
          BinaryInstallErrorCode.DOWNLOAD_TOO_MANY_REDIRECTS,
        );
      }
      const location = response.headers.location;
      if (typeof location !== 'string' || location === '') {
        throw new BinaryInstallError(
          'Binary download failed: redirect without a location',
          BinaryInstallErrorCode.DOWNLOAD_FAILED,
        );
      }
      current = assertAllowedUrl(resolveRedirect(location, current), options.allowedHosts);
      logger.debug(`downloadPinnedArchive: hop ${String(hop + 1)} → ${new URL(current).hostname}`);
      continue;
    }
    if (response.statusCode !== 200) {
      response.body.destroy();
      throw new BinaryInstallError(
        `Binary download failed: HTTP ${String(response.statusCode)}`,
        BinaryInstallErrorCode.DOWNLOAD_FAILED,
      );
    }
    const announced = Number(response.headers['content-length']);
    if (Number.isFinite(announced) && announced > options.maxBytes) {
      response.body.destroy();
      throw tooLarge(options.maxBytes);
    }
    // destPath is built by the installer inside its own temp dir, never from a response.
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    await pipeline(response.body, capBytes(options.maxBytes), fs.createWriteStream(destPath));
    return;
  }
}
