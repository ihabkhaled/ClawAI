import { parentPort, workerData } from 'node:worker_threads';

import type { ProjectRequest } from '../types/project.types';
import { buildProjectBundle } from '../utilities/project-build.utility';

// A throw here ends the worker with an error event, which the runner reports as CRASHED.
void buildProjectBundle(workerData as ProjectRequest).then((result) => {
  parentPort?.postMessage(result);
});
