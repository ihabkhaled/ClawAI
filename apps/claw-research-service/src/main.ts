import { ResearchRole } from './common/enums/research-role.enum';
import { AppConfig } from './app/config/app.config';

/**
 * One image, two programs (`RESEARCH_ROLE`). Each is imported only by its own role, so the API never
 * loads the worker's bootstrap and the worker never opens a port.
 */
async function bootstrap(): Promise<void> {
  const config = AppConfig.validate();
  if (config.RESEARCH_ROLE === ResearchRole.WORKER) {
    const worker = await import('./app/research-worker.bootstrap');
    await worker.bootstrapResearchWorker();
    return;
  }
  const api = await import('./app/research-api.bootstrap');
  await api.bootstrapResearchApi();
}

void bootstrap();
