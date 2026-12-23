import { parentPort, workerData } from 'node:worker_threads';

import type { NicheRequest } from '../types/niche.types';
import { buildNicheFile } from '../utilities/niche-file.utility';

// A throw here ends the worker with an error event, which the runner reports as a failed conversion.
void buildNicheFile(workerData as NicheRequest).then((result) => {
  parentPort?.postMessage(result);
});
