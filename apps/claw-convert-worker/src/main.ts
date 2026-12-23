import { fileURLToPath } from 'node:url';

import { pino } from 'pino';

import { loadWorkerConfig } from './core/config/worker.config';
import { startWorkerServer } from './core/http/worker-server';
import { childExecutor } from './core/jobs/child-executor';
import { ENGINE_LOADERS } from './engines/index';

async function bootstrap(): Promise<void> {
  const logger = pino({ name: 'convert-worker' });
  const worker = await startWorkerServer({
    ...loadWorkerConfig(),
    executor: childExecutor(
      // ESM: there is no __dirname.
      fileURLToPath(new URL('./job-child.js', import.meta.url)),
      [...ENGINE_LOADERS.keys()],
    ),
    logger,
  });
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      void worker.close().then(() => process.exit(0));
    });
  }
  logger.info({ port: worker.port }, 'the convert worker is listening');
}

void bootstrap();
