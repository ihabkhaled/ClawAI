import { Global, Module } from '@nestjs/common';

import { UsersRepository } from '../users/repositories/users.repository';
import { MetricsController } from './controllers/metrics.controller';
import { AuthMetricsService } from './services/auth-metrics.service';

/** Global so the quota service can count without importing the module (one registry per process). */
@Global()
@Module({
  controllers: [MetricsController],
  providers: [AuthMetricsService, UsersRepository],
  exports: [AuthMetricsService],
})
export class MetricsModule {}
