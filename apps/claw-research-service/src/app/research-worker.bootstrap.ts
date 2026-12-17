import { utimesSync, writeFileSync } from 'node:fs';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';

import { RESEARCH_WORKER_HEARTBEAT_MS } from '../common/constants/research-worker.constants';
import { DeepResearchSettingsService } from '../modules/deep-research/services/deep-research-settings.service';
import { DeepJobWorkerManager } from '../modules/deep-research/managers/deep-job-worker.manager';
import { AppModule } from './app.module';

/**
 * The container health check reads this file (`<tmp>/research-worker.heartbeat`, /tmp in the image); the path is a
 * literal here on purpose (tools/__tests__/deploy-prod-research-worker.test.mjs pins it against the compose check).
 */
function touchHeartbeat(): void {
  const now = new Date();
  try {
    utimesSync('/tmp/research-worker.heartbeat', now, now);
  } catch {
    writeFileSync('/tmp/research-worker.heartbeat', String(now.getTime()));
  }
}

/**
 * Starts the deep research worker as an application context: nothing listens on any port. The job
 * worker (`DeepJobWorkerManager`) starts with the module graph. The heartbeat file the container health check
 * reads is written once the graph is up (database, Redis and RabbitMQ connected), and after that only while the
 * job loop has ticked successfully: a dead loop stops the heartbeat and the container turns unhealthy.
 */
export async function bootstrapResearchWorker(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  // SIGTERM from a deploy: the worker manager gives its leases back (`onModuleDestroy`), then Nest
  // closes the connections and ends the process with the signal.
  app.enableShutdownHooks(['SIGTERM', 'SIGINT']);
  const worker = app.get(DeepJobWorkerManager);
  const settings = app.get(DeepResearchSettingsService);
  touchHeartbeat();
  void settings.markWorkerSeen();
  // Not unref'd: it also keeps the event loop alive for the job timers, which are.
  setInterval(() => {
    if (worker.isTicking()) {
      touchHeartbeat();
      // The admin readiness list reads this; it never throws and never moves the settings' `updatedAt`.
      void settings.markWorkerSeen();
    }
  }, RESEARCH_WORKER_HEARTBEAT_MS);
}
