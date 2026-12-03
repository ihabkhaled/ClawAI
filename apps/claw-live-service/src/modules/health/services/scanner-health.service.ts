import { Injectable } from '@nestjs/common';

import { AppConfig } from '../../../app/config/app.config';
import { HighlightScannerHealthRepository } from '../../highlights/upload-check/repositories/highlight-scanner-health.repository';
import type { HighlightScannerHealthReport } from '../../highlights/upload-check/types/highlight-upload-check.types';
import { highlightScannerHealthReport } from '../../highlights/upload-check/utilities/highlight-scanner-health.utility';
import { highlightUploadScanMaySkip } from '../../highlights/upload-check/utilities/highlight-upload-check-plan.utility';

/**
 * The upload scanner as `/health` reports it, read from the row the isolated worker writes (ADR-259 amendment).
 * This process has no route to the scanner and asks it nothing.
 */
@Injectable()
export class ScannerHealthService {
  constructor(private readonly repository: HighlightScannerHealthRepository) {}

  async report(): Promise<HighlightScannerHealthReport> {
    const config = AppConfig.get();
    const scanSkipped = highlightUploadScanMaySkip(config);
    const record = scanSkipped ? null : await this.repository.read();
    return highlightScannerHealthReport(record, Date.now(), {
      production: config.NODE_ENV === 'production',
      scanSkipped,
    });
  }
}
