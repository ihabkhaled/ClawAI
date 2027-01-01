import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';

import { PrismaService } from '../infrastructure/database/prisma/prisma.service';
import { HighlightGatewayTransportClient } from '../modules/highlights/worker/clients/highlight-gateway-transport.client';
import { HighlightGatewayClient } from '../modules/highlights/worker/clients/highlight-gateway.client';
import { HIGHLIGHT_WORKER_KEEP_ALIVE_MS } from '../modules/highlights/worker/constants/highlight-worker-runtime.constants';
import { HighlightWorkerReadinessService } from '../modules/highlights/worker/services/highlight-worker-readiness.service';
import { HighlightWorkerModule } from './highlight-worker.module';

/**
 * Starts the highlight worker as an application context: nothing listens on any port. It first waits
 * for its database role and the gateway; the engine, and with it the heartbeat the healthcheck
 * reads, starts only after.
 */
export async function bootstrapHighlightWorker(): Promise<void> {
  const database = new PrismaService();
  try {
    await new HighlightWorkerReadinessService().waitUntilReady(
      {
        probe: async () => {
          await database.query(
            database.raw.sql`SELECT 1 AS ok FROM highlight_policy_versions LIMIT 1`
              .returnsRow({ ok: 'pg/int4@1' })
              .build(),
          );
        },
      },
      new HighlightGatewayClient(new HighlightGatewayTransportClient()),
    );
  } finally {
    await database.onModuleDestroy();
  }
  const app = await NestFactory.createApplicationContext(HighlightWorkerModule, {
    bufferLogs: true,
  });
  app.useLogger(app.get(Logger));
  // The engine aborts its runs and releases its leases in onModuleDestroy; Nest then ends the
  // process with the signal.
  app.enableShutdownHooks(['SIGTERM', 'SIGINT']);
  setInterval(() => {
    // Only keeps the event loop alive.
  }, HIGHLIGHT_WORKER_KEEP_ALIVE_MS);
}
