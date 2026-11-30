import { LiveRole } from './common/enums/live-role.enum';
import { AppConfig } from './app/config/app.config';

/**
 * One image, two programs. Each is imported only by its own role: the highlight worker never loads
 * the API's modules (their definitions read secrets the worker does not have), and the API never
 * loads the worker's adapters.
 */
async function bootstrap(): Promise<void> {
  const config = AppConfig.validate();
  if (config.LIVE_ROLE === LiveRole.HIGHLIGHT_WORKER) {
    const worker = await import('./app/highlight-worker.bootstrap');
    await worker.bootstrapHighlightWorker();
    return;
  }
  const api = await import('./app/live-api.bootstrap');
  await api.bootstrapLiveApi();
}

void bootstrap();
