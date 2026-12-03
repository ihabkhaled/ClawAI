import { Module } from '@nestjs/common';
import { AlertMailAdapter } from './adapters/alert-mail.adapter';
import { AlertStateAdapter } from './adapters/alert-state.adapter';
import { PrometheusAdapter } from './adapters/prometheus.adapter';
import { HealthController } from './controllers/health.controller';
import { MetricsController } from './controllers/metrics.controller';
import { StatusPageController } from './controllers/status-page.controller';
import { ScannerNoticeManager } from './managers/scanner-notice.manager';
import { StatusHistoryManager } from './managers/status-history.manager';
import { HealthSnapshotService } from './services/health-snapshot.service';
import { HealthService } from './services/health.service';
import { MetricsService } from './services/metrics.service';
import { ScannerAlertService } from './services/scanner-alert.service';
import { StatusPageService } from './services/status-page.service';

@Module({
  controllers: [HealthController, MetricsController, StatusPageController],
  providers: [
    AlertMailAdapter,
    AlertStateAdapter,
    ScannerAlertService,
    ScannerNoticeManager,
    HealthService,
    HealthSnapshotService,
    MetricsService,
    PrometheusAdapter,
    StatusHistoryManager,
    StatusPageService,
  ],
})
export class HealthModule {}
