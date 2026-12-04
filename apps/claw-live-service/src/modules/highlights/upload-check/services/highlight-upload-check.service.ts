import { HighlightErrorCode } from '@claw/shared-types';
import { Inject, Injectable, Logger } from '@nestjs/common';

import { AppConfig } from '../../../../app/config/app.config';
import { HIGHLIGHT_MEDIA_TOOL_PORT } from '../../contracts/constants/highlight-tokens.constants';
import { HighlightProbeScope } from '../../contracts/enums/highlight-probe-scope.enum';
import { HIGHLIGHT_UPLOAD_HARD_MAX_BYTES } from '../../contracts/constants/highlight-scan-window.constants';
import { HighlightError } from '../../contracts/errors/highlight.error';
import type { MediaToolPort } from '../../contracts/ports/highlight-media-tool.port';
import type { HighlightMediaFileInfo } from '../../contracts/types/highlight-media.types';
import { highlightScanWindows } from '../../contracts/utilities/highlight-scan-window.utility';
import { highlightUploadSourcePath } from '../../contracts/utilities/highlight-upload-path.utility';
import { HIGHLIGHT_MEDIA_ROOT } from '../../media/constants/highlight-media.constants';
import { highlightSourceFileError } from '../../media/utilities/highlight-media-check.utility';
import { highlightUploadContentError } from '../../upload/utilities/highlight-upload-rules.utility';
import { HighlightUploadCheckCopyAdapter } from '../adapters/highlight-upload-check-copy.adapter';
import { HighlightUploadCheckFilesAdapter } from '../adapters/highlight-upload-check-files.adapter';
import { HighlightClamdClient } from '../clients/highlight-clamd.client';
import {
  HIGHLIGHT_UPLOAD_CHECK_MAX_ATTEMPTS,
  HighlightClamdFailure,
} from '../constants/highlight-upload-check.constants';
import { HighlightClamdError } from '../errors/highlight-clamd.error';
import type {
  HighlightClamdVerdict,
  HighlightScanTarget,
  HighlightUploadCheckOutcome,
  HighlightUploadClaim,
  HighlightUploadPassed,
} from '../types/highlight-upload-check.types';
import { highlightUploadRefused as refused } from '../utilities/highlight-upload-check-outcome.utility';
import { highlightUploadScanMaySkip } from '../utilities/highlight-upload-check-plan.utility';
import { highlightUploadSniff } from '../utilities/highlight-upload-sniff.utility';

/**
 * What a scan that ended for good (no verdict is not one of these) is refused as. The file is over a limit (the user's
 * own cap, or the scanner's: its own code, which never costs the user a job) or cannot be read.
 */
const SCAN_FAILURE_CODES: ReadonlyMap<HighlightClamdFailure, HighlightErrorCode> = new Map([
  [HighlightClamdFailure.OVERSIZE, HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE],
  [HighlightClamdFailure.SCAN_LIMIT, HighlightErrorCode.HIGHLIGHT_SOURCE_SCAN_LIMIT],
  [HighlightClamdFailure.FILE, HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE],
]);

/**
 * One run of the check of an uploaded video, in the isolated worker (ADR-259). The order is the point:
 *  1. the file is the size the API recorded, within the cap, and its first bytes are an MP4/MOV or
 *     WebM/Matroska signature (the extension, content type and name are never looked at);
 *  2. the upload is read ONCE into a worker-private, read-only copy (the API container writes the uploads volume,
 *     so the original could change after it was read); every step below reads that copy, never the original;
 *  3. ClamAV scans the whole copy over INSTREAM (the same pass hashes it). A copy above clamd's stream limit is
 *     scanned in overlapping windows that cover every byte (ADR-272); anything but clean on every window refuses it;
 *  4. only a clean copy is probed with ffprobe (the bounded media tool: `-protocol_whitelist file`, the format
 *     whitelist cut to mp4/mov and matroska/webm, 60 s, 256 KB of output, no decode), then the container, length and
 *     picture rules apply.
 * What is probed is exactly what was scanned. Infected is refused, never named; a scanner limit is "too large",
 * never "infected". A scanner with no verdict is RETRY, and the loop refuses the upload after its window: a file is
 * never accepted unscanned. The only file the run writes is its own copy, removed when the run ends; it never
 * moves or deletes an upload.
 */
@Injectable()
export class HighlightUploadCheckService {
  private readonly logger = new Logger(HighlightUploadCheckService.name);
  private warnedSkip = false;

  constructor(
    @Inject(HIGHLIGHT_MEDIA_ROOT) private readonly root: string,
    private readonly files: HighlightUploadCheckFilesAdapter,
    private readonly clamd: HighlightClamdClient,
    @Inject(HIGHLIGHT_MEDIA_TOOL_PORT) private readonly tool: MediaToolPort,
    private readonly copies: HighlightUploadCheckCopyAdapter,
  ) {}

  async run(
    claim: HighlightUploadClaim,
    signal: AbortSignal,
  ): Promise<HighlightUploadCheckOutcome> {
    if (claim.attempts > HIGHLIGHT_UPLOAD_CHECK_MAX_ATTEMPTS) {
      // Claimed again and again with no ending (the worker keeps dying on it): bounded, refused.
      return refused(HighlightErrorCode.HIGHLIGHT_UPLOAD_SCAN_UNAVAILABLE);
    }
    const path = highlightUploadSourcePath(this.root, claim.id);
    if (path === null) return refused(HighlightErrorCode.HIGHLIGHT_INVALID_STATE);
    const early = await this.preflight(path, claim);
    if (early !== null) return early;
    const copy = this.copies.pathOf(this.root, claim.id, claim.generation);
    // What an earlier claim of this upload left behind (a crash) goes before this one writes its own.
    await this.copies.removeSuperseded(this.root, claim.id, claim.generation);
    try {
      const copied = await this.privateCopy(path, copy, claim, signal);
      if (copied !== null) return copied;
      const scanned = await this.scan(copy, claim, signal);
      if ('kind' in scanned) return scanned;
      const facts = await this.probe(copy, claim, signal);
      return 'kind' in facts
        ? facts
        : { kind: 'PASSED', facts: { ...facts, sha256: scanned.sha256 } };
    } finally {
      await this.copies.remove(copy).catch(() => {
        this.logger.warn('a private copy of an upload could not be removed');
      });
    }
  }

  /**
   * Reads the upload once into the private copy, then checks the COPY: the size the API recorded (a file that grew
   * or shrank while it was read is incomplete) and the signature again. Null when the copy is sound. A disk that
   * cannot hold it is no verdict (retried), never a pass.
   */
  private async privateCopy(
    source: string,
    copy: string,
    claim: HighlightUploadClaim,
    signal: AbortSignal,
  ): Promise<HighlightUploadCheckOutcome | null> {
    let bytes: bigint;
    try {
      bytes = await this.copies.copy(source, copy, claim.sizeBytes, signal);
    } catch (error: unknown) {
      if (signal.aborted) throw error;
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        return refused(HighlightErrorCode.HIGHLIGHT_SOURCE_EXPIRED);
      }
      this.logger.warn('the private copy of an upload could not be made');
      return { kind: 'RETRY' };
    }
    if (bytes !== claim.sizeBytes) return refused(HighlightErrorCode.HIGHLIGHT_SOURCE_INCOMPLETE);
    const signature = await this.files.head(copy).then(highlightUploadSniff, () => null);
    return signature === null ? refused(HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED) : null;
  }

  /** The size the API recorded, within the cap, and a real container signature: or the refusal. */
  private async preflight(
    path: string,
    claim: HighlightUploadClaim,
  ): Promise<HighlightUploadCheckOutcome | null> {
    const bytes = await this.files.fileBytes(path);
    if (bytes === null) return refused(HighlightErrorCode.HIGHLIGHT_SOURCE_EXPIRED);
    if (bytes !== claim.sizeBytes) return refused(HighlightErrorCode.HIGHLIGHT_SOURCE_INCOMPLETE);
    // Above the cap stored with the check, or above what the scanner can take: refused, never skipped.
    if (bytes > claim.maxBytes || bytes > BigInt(HIGHLIGHT_UPLOAD_HARD_MAX_BYTES)) {
      return refused(HighlightErrorCode.HIGHLIGHT_SOURCE_TOO_LARGE);
    }
    const signature = await this.files.head(path).then(highlightUploadSniff, () => null);
    return signature === null ? refused(HighlightErrorCode.HIGHLIGHT_SOURCE_UNSUPPORTED) : null;
  }

  /** What ffprobe measured on a file that passed the content and length rules, or the refusal. */
  private async probe(
    path: string,
    claim: HighlightUploadClaim,
    signal: AbortSignal,
  ): Promise<Omit<HighlightUploadPassed, 'sha256'> | HighlightUploadCheckOutcome> {
    let info: HighlightMediaFileInfo;
    try {
      info = await this.tool.probeFile(path, signal, HighlightProbeScope.UPLOAD);
    } catch (error: unknown) {
      if (signal.aborted) throw error;
      return refused(
        error instanceof HighlightError
          ? error.code
          : HighlightErrorCode.HIGHLIGHT_SOURCE_UNREADABLE,
      );
    }
    const content =
      highlightUploadContentError(info) ??
      highlightSourceFileError(info, {
        expectedMs: info.durationMs,
        maxSeconds: claim.maxSeconds,
        maxHeight: claim.maxHeight,
      });
    return content === null
      ? { durationMs: info.durationMs, width: info.width, height: info.height }
      : refused(content);
  }

  /**
   * One scan of the whole file, or one per window when it is above the scanner's limit: the first window that is
   * not clean ends it (a failure throws), and only then is the whole file hashed.
   */
  private async verdictOf(
    path: string,
    claim: HighlightScanTarget,
    signal: AbortSignal,
  ): Promise<HighlightClamdVerdict> {
    const { sizeBytes, maxBytes } = claim;
    const windows = highlightScanWindows(sizeBytes);
    if (windows.length === 1) return this.clamd.scanFile(path, sizeBytes, maxBytes, signal);
    for (const window of windows) {
      const verdict = await this.clamd.scanFile(path, sizeBytes, maxBytes, signal, window);
      if (verdict.kind !== 'CLEAN') return verdict;
    }
    return { kind: 'CLEAN', sha256: await this.files.sha256(path, signal), bytes: sizeBytes };
  }

  /**
   * The file's sha256 when it is clean, else the outcome that ends the run. Also the scan of a link download
   * (`HighlightSourceScanService`, G3): one scan path, one set of fail-closed rules.
   */
  async scan(
    path: string,
    claim: HighlightScanTarget,
    signal: AbortSignal,
  ): Promise<{ sha256: string } | HighlightUploadCheckOutcome> {
    if (highlightUploadScanMaySkip(AppConfig.get())) {
      if (!this.warnedSkip) {
        this.warnedSkip = true;
        this.logger.warn(
          'the virus scan is skipped by the development switch (never in production)',
        );
      }
      return { sha256: await this.files.sha256(path, signal) };
    }
    try {
      const verdict = await this.verdictOf(path, claim, signal);
      if (verdict.kind === 'INFECTED') {
        // A boolean only: the signature name is never logged, stored or shown.
        this.logger.warn('an uploaded file did not pass the safety scan (infected=true)');
        return refused(HighlightErrorCode.HIGHLIGHT_UPLOAD_INFECTED);
      }
      return { sha256: verdict.sha256 };
    } catch (error: unknown) {
      if (signal.aborted) throw error;
      const failure = error instanceof HighlightClamdError ? error.failure : null;
      const code = failure === null ? undefined : SCAN_FAILURE_CODES.get(failure);
      if (code !== undefined) return refused(code);
      this.logger.warn(`the virus scanner gave no verdict (${failure ?? 'UNKNOWN'})`);
      return { kind: 'RETRY' };
    }
  }
}
