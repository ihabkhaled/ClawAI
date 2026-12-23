import { Injectable, Logger, Optional } from '@nestjs/common';
import { ClamScanOutcome } from '../../../common/enums/clam-scan-outcome.enum';
import { ClamavClient } from '../../../infrastructure/clamav/clamav.client';
import {
  detectZipBomb,
  sanitizeFilename,
  validateFilename,
  validateMagicBytes,
  validateMediaClassHead,
} from '../../../common/utilities/file-validator.utility';
import { sniffArchiveFormat } from '../../../common/utilities/archive-format.utility';
import { readStreamHead } from '../../../common/utilities/stream-head.utility';
import { CLAMAV_STREAM_IDLE_TIMEOUT_MS } from '../../../common/constants/clamav.constants';
import {
  inspectMarkedPackage,
  isMarkedPackageMimeType,
} from '../../../common/utilities/marked-package-check.utility';
import { inspectOoxmlPackage } from '../../../common/utilities/ooxml-package-check.utility';
import { throwIfSecurityRefused } from '../../../common/utilities/security-verdict.utility';
import { FileMediaMetricsService } from '../../metrics/services/file-media-metrics.service';
import { OOXML_MIME_TYPES } from '../constants/ooxml.constants';
import {
  MEDIA_ARCHIVE_REFUSED_REASON,
  SCAN_STREAM_HEAD_BYTES,
} from '../constants/scan-stream.constants';
import type { MediaStreamCheckOptions } from '../types/scan-stream.types';
import type { FileSecurityCheck, FileSecurityCheckResult } from '../types/file-security.types';

@Injectable()
export class FileSecurityManager {
  private readonly logger = new Logger(FileSecurityManager.name);

  /** `metrics` is absent only in a test that builds the manager by hand. */
  constructor(
    private readonly clamav: ClamavClient,
    @Optional() private readonly metrics?: FileMediaMetricsService,
  ) {}

  async runAllChecks(
    filename: string,
    mimeType: string,
    buffer: Buffer,
  ): Promise<FileSecurityCheckResult> {
    // Rule 73: a scan is never logged with the file's name (it can name a person or be a link).
    this.logger.log(`runAllChecks: scanning a file (${mimeType}, ${String(buffer.length)} bytes)`);

    const checks: FileSecurityCheck[] = [];

    const filenameCheck = validateFilename(filename);
    checks.push({
      name: 'filename_validation',
      passed: filenameCheck.valid,
      reason: filenameCheck.reason,
    });

    const magicCheck = await validateMagicBytes(buffer, mimeType);
    checks.push({ name: 'magic_bytes', passed: magicCheck.valid, reason: magicCheck.reason });

    const bombCheck = detectZipBomb(buffer);
    checks.push({ name: 'zip_bomb_detection', passed: bombCheck.valid, reason: bombCheck.reason });

    // A .docx / .xlsx / .pptx is a ZIP of parts: no macro project, no external fetch-on-open relationship.
    if (OOXML_MIME_TYPES.has(mimeType)) {
      const ooxmlCheck = inspectOoxmlPackage(buffer);
      checks.push({ name: 'ooxml_package', passed: ooxmlCheck.valid, reason: ooxmlCheck.reason });
    }

    if (isMarkedPackageMimeType(mimeType)) {
      const packageCheck = inspectMarkedPackage(buffer, mimeType);
      checks.push({
        name: 'document_package',
        passed: packageCheck.valid,
        reason: packageCheck.reason,
      });
    }

    const scanResult = await this.clamav.scan(buffer);
    this.metrics?.recordAntivirusScan(scanResult.outcome);
    checks.push({ name: 'antivirus_scan', passed: scanResult.clean, reason: scanResult.reason });

    const allPassed = checks.every((c) => c.passed);
    // Retryable only when the scanner being down is the SOLE failure: a file
    // that also failed a content check is rejected outright, as before.
    const antivirusUnavailable =
      scanResult.outcome === ClamScanOutcome.UNAVAILABLE &&
      checks.every((c) => c.passed || c.name === 'antivirus_scan');

    if (!allPassed) {
      const failed = checks.filter((c) => !c.passed);
      this.logger.warn(
        `runAllChecks: REJECTED a file — ${failed.map((f) => `${f.name}: ${f.reason}`).join(', ')}`,
      );
    } else {
      this.logger.debug(`runAllChecks: a file passed all ${String(checks.length)} security checks`);
    }

    return {
      passed: allPassed,
      checks,
      antivirusUnavailable,
      ...(antivirusUnavailable && scanResult.neverReached ? { scannerNeverReached: true } : {}),
    };
  }

  /**
   * The whole pipeline, then the refusal every route shares (422 with reason codes, or 503
   * ANTIVIRUS_UNAVAILABLE when the scanner is the sole failing check). Resolves only for bytes that
   * passed. For routes that hold bytes but store nothing: call it BEFORE any parser, ffprobe/ffmpeg
   * or provider (ADR-262).
   */
  async assertClean(filename: string, mimeType: string, buffer: Buffer): Promise<void> {
    throwIfSecurityRefused(await this.runAllChecks(filename, mimeType, buffer));
  }

  /**
   * The checks for a recording that arrives as a stream and is never held whole (ADR-262 addendum). Its first
   * bytes must be a container of the declared class (video or audio) and not an archive; then the stream is
   * piped to clamd. A file NAME and the archive-bomb check do not apply to a media container (the name is
   * never read and a recording is not unpacked), so they are not run. A head that fails stops here: the
   * rest of the body is not sent to clamd. Throws `ClamavSocketError` for a body that is longer or shorter
   * than it declared, a sender that left or stalled, or the deadline; the caller maps them.
   */
  async runMediaStreamChecks(
    source: AsyncIterable<Buffer>,
    options: MediaStreamCheckOptions,
  ): Promise<FileSecurityCheckResult> {
    this.logger.log(
      `runMediaStreamChecks: scanning a ${options.mediaClass} stream (${String(options.declaredBytes)} bytes)`,
    );
    const { head, chunks } = await readStreamHead(
      source,
      Math.min(SCAN_STREAM_HEAD_BYTES, options.declaredBytes),
      { idleMs: CLAMAV_STREAM_IDLE_TIMEOUT_MS, signal: options.signal },
    );

    const checks: FileSecurityCheck[] = [];
    const magicCheck = validateMediaClassHead(head, options.mediaClass, options.declaredBytes);
    checks.push({ name: 'magic_bytes', passed: magicCheck.valid, reason: magicCheck.reason });
    const isArchive = sniffArchiveFormat(head) !== null;
    checks.push({
      name: 'zip_bomb_detection',
      passed: !isArchive,
      reason: isArchive ? MEDIA_ARCHIVE_REFUSED_REASON : 'not_archive',
    });
    if (checks.some((check) => !check.passed)) {
      const failed = checks.filter((check) => !check.passed);
      this.logger.warn(
        `runMediaStreamChecks: REJECTED a stream — ${failed.map((f) => `${f.name}: ${f.reason}`).join(', ')}`,
      );
      return { passed: false, checks, antivirusUnavailable: false };
    }

    const scanResult = await this.clamav.scanStream(chunks, {
      signal: options.signal,
      expectedBytes: options.declaredBytes,
    });
    this.metrics?.recordAntivirusScan(scanResult.outcome);
    checks.push({ name: 'antivirus_scan', passed: scanResult.clean, reason: scanResult.reason });
    const antivirusUnavailable = scanResult.outcome === ClamScanOutcome.UNAVAILABLE;
    if (!scanResult.clean) {
      this.logger.warn('runMediaStreamChecks: REJECTED a stream — antivirus_scan');
    }
    return { passed: scanResult.clean, checks, antivirusUnavailable };
  }

  getSanitizedFilename(filename: string): string {
    return sanitizeFilename(filename);
  }
}
