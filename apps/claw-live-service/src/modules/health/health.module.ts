import { Module } from '@nestjs/common';

import { HighlightScannerHealthRepository } from '../highlights/upload-check/repositories/highlight-scanner-health.repository';
import { VideoDownloaderHealthClient } from './clients/video-downloader-health.client';
import { HealthController } from './controllers/health.controller';
import { HealthService } from './services/health.service';
import { ProcessHealthService } from './services/process-health.service';
import { ScannerHealthService } from './services/scanner-health.service';

@Module({
  controllers: [HealthController],
  providers: [
    HealthService,
    ScannerHealthService,
    ProcessHealthService,
    VideoDownloaderHealthClient,
    HighlightScannerHealthRepository,
  ],
})
export class HealthModule {}
