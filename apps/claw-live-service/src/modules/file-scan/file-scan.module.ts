import { Module } from '@nestjs/common';

import { FileScanClient } from './clients/file-scan.client';
import { LiveMediaGuardService } from './services/live-media-guard.service';

/**
 * The scan of bytes a user or a third party hands Live (browser audio chunks, HLS segments, recordings): one
 * client of file-service's scan endpoint and the guard that sniffs, sizes and scans before anything parses,
 * stores or queues them. Imported by the sessions and processing modules.
 */
@Module({
  providers: [FileScanClient, LiveMediaGuardService],
  exports: [LiveMediaGuardService],
})
export class FileScanModule {}
