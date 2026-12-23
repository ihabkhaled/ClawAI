import { runEngine } from './core/jobs/run-engine.utility';
import type { JobSpec } from './core/types/job.types';
import { ENGINE_LOADERS } from './engines/index';

/** Entry point of one job process: one message in, one result out. */
process.once('message', (message) => {
  const { spec, workDir } = message as { spec: JobSpec; workDir: string };
  void runEngine(ENGINE_LOADERS, spec, workDir, new AbortController().signal).then((result) =>
    process.send?.(result),
  );
});
