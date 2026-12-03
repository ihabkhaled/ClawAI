import { Global, Module } from '@nestjs/common';

import { HIGHLIGHT_DATA_ROOT } from '../contracts/constants/highlight-storage.constants';
import { HIGHLIGHT_SOURCE_SCAN_PORT } from '../contracts/constants/highlight-tokens.constants';
import { HIGHLIGHT_MEDIA_ROOT } from '../media/constants/highlight-media.constants';
import { HighlightUploadCheckCopyAdapter } from './adapters/highlight-upload-check-copy.adapter';
import { HighlightUploadCheckFilesAdapter } from './adapters/highlight-upload-check-files.adapter';
import { HighlightClamdClient } from './clients/highlight-clamd.client';
import { HighlightScannerHealthRepository } from './repositories/highlight-scanner-health.repository';
import { HighlightUploadCheckRepository } from './repositories/highlight-upload-check.repository';
import { HighlightScannerHealthReporterService } from './services/highlight-scanner-health-reporter.service';
import { HighlightSourceScanService } from './services/highlight-source-scan.service';
import { HighlightUploadCheckLoopService } from './services/highlight-upload-check-loop.service';
import { HighlightUploadCheckService } from './services/highlight-upload-check.service';

/**
 * The isolated check of an uploaded video (ADR-259): magic bytes, ClamAV over INSTREAM, ffprobe. It is in the
 * highlight worker's module list and in `HighlightsModule` (the single-process `all` role), and its loop starts
 * only where the Highlight engine runs, so in the `api` role it is an inert set of classes: the API container
 * never scans or probes an upload. Needs HIGHLIGHT_MEDIA_TOOL_PORT (media), provided in both graphs. It also
 * provides and exports HIGHLIGHT_SOURCE_SCAN_PORT (G3): the sniff and scan of a link download, used by ACQUIRE.
 * The same roles run the scanner health reporter: one row a minute that live-service's `/health` reads.
 */
@Global()
@Module({
  providers: [
    { provide: HIGHLIGHT_MEDIA_ROOT, useValue: HIGHLIGHT_DATA_ROOT },
    HighlightUploadCheckFilesAdapter,
    HighlightUploadCheckCopyAdapter,
    HighlightClamdClient,
    HighlightUploadCheckRepository,
    HighlightUploadCheckService,
    HighlightUploadCheckLoopService,
    HighlightSourceScanService,
    HighlightScannerHealthRepository,
    HighlightScannerHealthReporterService,
    { provide: HIGHLIGHT_SOURCE_SCAN_PORT, useExisting: HighlightSourceScanService },
  ],
  exports: [HIGHLIGHT_SOURCE_SCAN_PORT],
})
export class HighlightUploadCheckModule {}
