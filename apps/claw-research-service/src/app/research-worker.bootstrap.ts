import { utimesSync, writeFileSync } from 'node:fs';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';

import { RESEARCH_WORKER_HEARTBEAT_MS } from '../common/constants/research-worker.constants';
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
 * worker (`DeepJobWorkerManager`) starts with the module graph; the heartbeat file the container
 * health check reads starts only after the graph is up (database, Redis and RabbitMQ connected).
 */
export async function bootstrapResearchWorker(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, { bufferLogs: true });
  app.useLogger(app.get(Logger));
  // SIGTERM from a deploy: the worker manager gives its leases back (`onModuleDestroy`), then Nest
  // closes the connections and ends the process with the signal.
  app.enableShutdownHooks(['SIGTERM', 'SIGINT']);
  touchHeartbeat();
  // Not unref'd: it also keeps the event loop alive for the job timers, which are.
  setInterval(touchHeartbeat, RESEARCH_WORKER_HEARTBEAT_MS);
}
