import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

import { JOB_CONTENT_TYPE, WORKER_HEALTH_PATH, WORKER_JOBS_PATH } from '@claw/shared-convert';

import { WORKER_SERVICE_NAME } from '../constants/worker.constants';
import { JobGate } from '../jobs/job-gate';
import { sweepJobScratch } from '../scratch/job-scratch.utility';
import type { RunningWorker, WorkerOptions, WorkerState } from '../types/server.types';
import { handleJob } from './job-handler';

function health(state: WorkerState, response: ServerResponse): void {
  response.writeHead(200, { 'content-type': 'application/json' }).end(
    JSON.stringify({
      status: 'ok',
      service: WORKER_SERVICE_NAME,
      engines: state.executor.engineIds(),
      active: state.gate.active + state.mediaGate.active + state.heavyGate.active,
      queued: state.gate.queued + state.mediaGate.queued + state.heavyGate.queued,
    }),
  );
}

function route(state: WorkerState, request: IncomingMessage, response: ServerResponse): void {
  if (request.method === 'GET' && request.url === WORKER_HEALTH_PATH) {
    health(state, response);
    return;
  }
  const isJob =
    request.method === 'POST' &&
    request.url === WORKER_JOBS_PATH &&
    request.headers['content-type'] === JOB_CONTENT_TYPE;
  if (!isJob) {
    response.writeHead(404, { connection: 'close' }).end();
    return;
  }
  void handleJob(state, request, response).catch(() => {
    response.destroy();
  });
}

/** The worker's whole surface: health and one job route. It trusts only its internal network. */
export async function startWorkerServer(options: WorkerOptions): Promise<RunningWorker> {
  const state: WorkerState = {
    scratchRoot: options.scratchRoot,
    executor: options.executor,
    logger: options.logger,
    gate: new JobGate(),
    mediaGate: new JobGate(),
    heavyGate: new JobGate(),
  };
  await sweepJobScratch(options.scratchRoot);
  const server = createServer((request, response) => {
    route(state, request, response);
  });
  // Node's own limit would also count the wait for a slot; the job handler limits each transfer.
  server.requestTimeout = 0;
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port, options.host, resolve);
  });
  const address = server.address();
  return {
    port: typeof address === 'object' && address !== null ? address.port : options.port,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
        server.closeAllConnections();
      }),
  };
}
