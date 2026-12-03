import { HighlightErrorCode } from '@claw/shared-types';
import { Injectable } from '@nestjs/common';

import { HIGHLIGHT_CLAMD_MAX_STREAM_BYTES } from '../../contracts/constants/highlight-policy.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { HighlightSourceScanPort } from '../../contracts/ports/highlight-source-scan.port';
import { HighlightUploadCheckFilesAdapter } from '../adapters/highlight-upload-check-files.adapter';
import { HIGHLIGHT_SOURCE_SNIFF_BYTES } from '../constants/highlight-upload-check.constants';
import { highlightSourceSniff } from '../utilities/highlight-source-sniff.utility';
import { HighlightUploadCheckService } from './highlight-upload-check.service';

/**
 * The check of a file a LINK download produced (audit gap G3), in the isolated worker, between the download and
 * the first ffprobe. The order is the upload check's: size and cap, the file's own first bytes (an MP4/MOV,
 * Matroska/WebM, MPEG-TS or FLV signature: the extension yt-dlp gave it is never looked at), then ClamAV over
 * INSTREAM. It reuses the upload check's scan (the same client, the same fail-closed outcomes, the same explicit
 * development switch) and adds no scanner. An infected file is refused and never named; a scanner with no verdict
 * is `HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE` (the engine retries the unit, then fails it): a file is never accepted
 * unscanned. It reads only; the caller deletes a refused file.
 */
@Injectable()
export class HighlightSourceScanService implements HighlightSourceScanPort {
  constructor(
    private readonly files: HighlightUploadCheckFilesAdapter,
    private readonly check: HighlightUploadCheckService,
  ) {}

  async scanDownloaded(
    path: string,
    request: { maxBytes: bigint },
    signal: AbortSignal,
  ): Promise<{ sha256: string }> {
    const bytes = await this.files.fileBytes(path);
    if (bytes === null || bytes === 0n) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_FAILED);
    }
    const scannable = BigInt(HIGHLIGHT_CLAMD_MAX_STREAM_BYTES);
    // Above the cap the policy gave: the user's own limit, as before. Above what the scanner can take: a limit WE
    // introduced, its own code (it never costs the user a job). Either way refused, never skipped (ADR-259, "Not chosen").
    if (bytes > request.maxBytes) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE);
    }
    if (bytes > scannable) throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_SCAN_LIMIT);
    const maxBytes = request.maxBytes < scannable ? request.maxBytes : scannable;
    const head = await this.files.head(path, HIGHLIGHT_SOURCE_SNIFF_BYTES).catch(() => null);
    if (head === null || highlightSourceSniff(head) === null) {
      throw new HighlightError(HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED);
    }
    const scanned = await this.check.scan(path, { sizeBytes: bytes, maxBytes }, signal);
    if (!('kind' in scanned)) return { sha256: scanned.sha256 };
    if (scanned.kind === 'REFUSED') throw new HighlightError(scanned.code);
    // RETRY (no verdict) and anything else that is not a clean hash: never a pass.
    throw new HighlightError(HighlightErrorCode.HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE);
  }
}
