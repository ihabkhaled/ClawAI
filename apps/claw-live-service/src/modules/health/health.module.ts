import { Module } from '@nestjs/common';

import { HighlightScannerHealthRepository } from '../highlights/upload-check/repositories/highlight-scanner-health.repository';
import { HealthController } from './controllers/health.controller';
import { HealthService } from './services/health.service';
import { ScannerHealthService } from './services/scanner-health.service';

@Module({
  controllers: [HealthController],
  providers: [HealthService, ScannerHealthService, HighlightScannerHealthRepository],
})
export class HealthModule {}
