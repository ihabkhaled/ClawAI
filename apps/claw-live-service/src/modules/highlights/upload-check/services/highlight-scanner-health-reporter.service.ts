import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';

import { AppConfig } from '../../../../app/config/app.config';
import { currentRoleRunsHighlightEngine } from '../../../../common/utilities/live-role.utility';
import { HighlightClamdClient } from '../clients/highlight-clamd.client';
import {
  HIGHLIGHT_SCANNER_MISSES_BEFORE_DOWN,
  HIGHLIGHT_SCANNER_PROBE_MS,
} from '../constants/highlight-upload-check.constants';
import { HighlightScannerHealthRepository } from '../repositories/highlight-scanner-health.repository';
import type {
  HighlightScannerCondition,
  HighlightScannerProbe,
} from '../types/highlight-upload-check.types';
import {
  areHighlightSignaturesFresh,
  parseHighlightClamdVersion,
} from '../utilities/highlight-scanner-health.utility';
import { highlightUploadScanMaySkip } from '../utilities/highlight-upload-check-plan.utility';

/**
 * The worker is the only container that can reach the upload scanner, so it is the one that watches it: once a
 * minute it asks clamd `zVERSION` and writes the answer to one database row (ADR-259 amendment). It opens no new
 * path. Only the condition and the signature age are logged, never an address or a socket message.
 */
@Injectable()
export class HighlightScannerHealthReporterService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(HighlightScannerHealthReporterService.name);
  private timer: NodeJS.Timeout | undefined;
  private condition: HighlightScannerCondition = 'ok';
  private misses = 0;

  constructor(
    private readonly clamd: HighlightClamdClient,
    private readonly repository: HighlightScannerHealthRepository,
  ) {}

  onApplicationBootstrap(): void {
    // Only the role that holds the path to the scanner, and never a development stack that runs none.
    if (!currentRoleRunsHighlightEngine() || highlightUploadScanMaySkip(AppConfig.get())) return;
    void this.report();
    this.timer = setInterval(() => void this.report(), HIGHLIGHT_SCANNER_PROBE_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  /** One probe and at most one write: a first miss leaves the row as it is. Never throws. */
  async report(): Promise<void> {
    const probe = await this.probe();
    this.misses = probe.reachable ? 0 : this.misses + 1;
    if (!probe.reachable && this.misses < HIGHLIGHT_SCANNER_MISSES_BEFORE_DOWN) return;
    this.logChange(probe);
    try {
      await this.repository.save(probe);
    } catch {
      this.logger.warn('the scanner health row could not be written');
    }
  }

  private async probe(): Promise<HighlightScannerProbe> {
    const unreachable = { reachable: false, signatureVersion: null, signatureBuiltAt: null };
    try {
      const version = parseHighlightClamdVersion(await this.clamd.version());
      return version === null ? unreachable : { reachable: true, ...version };
    } catch {
      return unreachable;
    }
  }

  private logChange(probe: HighlightScannerProbe): void {
    const now = Date.now();
    let condition: HighlightScannerCondition = 'unreachable';
    if (probe.reachable) {
      condition = areHighlightSignaturesFresh(probe.signatureBuiltAt, now)
        ? 'ok'
        : 'stale-signatures';
    }
    if (condition === this.condition) return;
    this.condition = condition;
    const age =
      probe.signatureBuiltAt === null
        ? 'unknown'
        : String(Math.floor((now - probe.signatureBuiltAt.getTime()) / 3_600_000));
    const line = `upload scanner: condition=${condition} signatureAgeHours=${age}`;
    if (condition === 'ok') this.logger.log(line);
    else this.logger.warn(line);
  }
}
