import { Injectable } from '@nestjs/common';

import { FileScanVerdict } from '../../../common/enums/file-scan-verdict.enum';
import { ImportErrorCode } from '../../../common/enums/import-error-code.enum';
import { FileScanClient } from '../clients/file-scan.client';
import {
  FILE_SCAN_CACHE_MAX_ENTRIES,
  FILE_SCAN_CACHE_TTL_MS,
  FILE_SCAN_CONCURRENCY,
  FILE_SCAN_SOURCE_FILE_MIME,
  FILE_SCAN_SOURCE_FILE_NAME,
} from '../constants/file-scan.constants';
import { PluginImportError } from '../errors/plugin-import.error';
import type { FileScanInput } from '../types/file-scan.types';
import type { BundleFile } from '../types/plugin-import.types';
import { archiveScanTarget } from '../utilities/archive-scan-target.utility';
import { CleanVerdictCache } from '../utilities/clean-verdict-cache.utility';

/**
 * Every byte an import reads is scanned by file-service BEFORE any reader or parser sees it (owner order
 * 2026-12-03, rule 69). An uploaded archive is scanned whole: ClamAV opens it, so what is inside is covered
 * without us extracting anything first. Files fetched from GitHub are scanned one by one. A refusal or a
 * missing verdict both stop the import; only a clean verdict lets it continue.
 */
@Injectable()
export class ImportScanManager {
  private readonly clean = new CleanVerdictCache(
    FILE_SCAN_CACHE_MAX_ENTRIES,
    FILE_SCAN_CACHE_TTL_MS,
  );

  private readonly inFlight = new Map<string, Promise<FileScanVerdict>>();

  constructor(private readonly scanner: FileScanClient) {}

  /**
   * The archive is named by what its magic bytes say it is: the user's own file name is never sent. An empty
   * upload has nothing to scan (file-service refuses an empty body); the archive reader then refuses it as an
   * empty upload, as before.
   */
  async assertArchiveClean(archive: Buffer): Promise<void> {
    if (archive.length === 0) return;
    this.assertVerdict(
      await this.scanner.scan({ ...archiveScanTarget(archive), content: archive }),
    );
  }

  /**
   * Text documents fetched from a repository, scanned as plain text; the first bad verdict stops the rest.
   * Empty files are skipped (nothing to scan), identical bytes are scanned once, and a refusal of the bytes
   * wins over an outage seen at the same time.
   */
  async assertFilesClean(files: readonly BundleFile[]): Promise<void> {
    const pending = files.filter((file) => file.content.length > 0);
    let next = 0;
    const state: { stopped: FileScanVerdict | null } = { stopped: null };
    const worker = async (): Promise<void> => {
      while (state.stopped !== FileScanVerdict.REJECTED) {
        const file = pending.at(next);
        next += 1;
        if (file === undefined) return;
        const verdict = await this.scanFetched(file.content);
        if (verdict === FileScanVerdict.CLEAN) continue;
        state.stopped = this.worse(state.stopped, verdict);
        if (verdict === FileScanVerdict.UNAVAILABLE) return;
      }
    };
    const workers = Math.min(FILE_SCAN_CONCURRENCY, pending.length);
    await Promise.all(Array.from({ length: workers }, () => worker()));
    this.assertVerdict(state.stopped ?? FileScanVerdict.CLEAN);
  }

  private async scanFetched(content: Buffer): Promise<FileScanVerdict> {
    if (this.clean.isKnownClean(content)) return FileScanVerdict.CLEAN;
    // Identical bytes asked for at the same moment share one call.
    const key = this.clean.keyOf(content);
    const running = this.inFlight.get(key);
    if (running !== undefined) return running;
    const input: FileScanInput = {
      filename: FILE_SCAN_SOURCE_FILE_NAME,
      mimeType: FILE_SCAN_SOURCE_FILE_MIME,
      content,
    };
    const call = this.scanner.scan(input).then((verdict) => {
      if (verdict === FileScanVerdict.CLEAN) this.clean.remember(content);
      return verdict;
    });
    this.inFlight.set(key, call);
    try {
      return await call;
    } finally {
      this.inFlight.delete(key);
    }
  }

  /** A refusal of the bytes outranks an outage. */
  private worse(current: FileScanVerdict | null, next: FileScanVerdict): FileScanVerdict {
    return current === FileScanVerdict.REJECTED || next === FileScanVerdict.REJECTED
      ? FileScanVerdict.REJECTED
      : next;
  }

  private assertVerdict(verdict: FileScanVerdict): void {
    if (verdict === FileScanVerdict.CLEAN) return;
    throw verdict === FileScanVerdict.REJECTED
      ? new PluginImportError(ImportErrorCode.SCAN_REJECTED, 'the security scan refused this file')
      : new PluginImportError(
          ImportErrorCode.SCAN_UNAVAILABLE,
          'the security scan is not available right now',
        );
  }
}
