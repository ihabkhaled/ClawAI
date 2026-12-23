import type { FileEngine } from '@claw/shared-types';

import type { JobExecutor } from '../types/job.types';
import { runEngine } from './run-engine.utility';

/**
 * Runs engines in this process. For engine tests only: a JavaScript parser stuck on hostile bytes
 * cannot be stopped here, which is why the server uses the child-process executor.
 */
export function inProcessExecutor(engines: readonly FileEngine[]): JobExecutor {
  const loaders = new Map(engines.map((engine) => [engine.id, () => Promise.resolve(engine)]));
  return {
    engineIds: () => engines.map((engine) => engine.id),
    execute: (spec, workDir, signal) => runEngine(loaders, spec, workDir, signal),
  };
}
