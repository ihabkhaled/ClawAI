import { Module } from '@nestjs/common';

import { MetricsController } from './controllers/metrics.controller';
import { PaymentMetricsService } from './services/payment-metrics.service';

/** One registry per process: other modules import this and register a section on `PaymentMetricsService`. */
@Module({
  controllers: [MetricsController],
  providers: [PaymentMetricsService],
  exports: [PaymentMetricsService],
})
export class PaymentMetricsModule {}
