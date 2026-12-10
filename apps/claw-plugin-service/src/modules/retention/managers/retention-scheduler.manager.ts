import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';

import {
  RETENTION_FIRST_RUN_DELAY_MS,
  RETENTION_INTERVAL_MS,
} from '../constants/retention.constants';
import { RetentionService } from '../services/retention.service';

/** Runs the retention sweep shortly after boot and then every few hours. The timers never hold the process open. */
@Injectable()
export class RetentionScheduler implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RetentionScheduler.name);
  private firstRun: NodeJS.Timeout | undefined;
  private interval: NodeJS.Timeout | undefined;

  constructor(private readonly retention: RetentionService) {}

  onModuleInit(): void {
    this.firstRun = setTimeout(() => {
      void this.run();
      this.interval = setInterval(() => void this.run(), RETENTION_INTERVAL_MS);
      this.interval.unref();
    }, RETENTION_FIRST_RUN_DELAY_MS);
    this.firstRun.unref();
  }

  onModuleDestroy(): void {
    clearTimeout(this.firstRun);
    clearInterval(this.interval);
  }

  private async run(): Promise<void> {
    try {
      await this.retention.sweep(new Date());
    } catch {
      this.logger.error('run: the retention sweep failed; it runs again later');
    }
  }
}
