import type { IncomingMessage, ServerResponse } from 'node:http';

import type { FrameReader, JobHeader } from '@claw/shared-convert';

import type { JobGate } from '../jobs/job-gate';
import type { JobExecutor } from './job.types';
import type { WorkerLogger } from './logger.types';

export type WorkerState = {
  scratchRoot: string;
  executor: JobExecutor;
  gate: JobGate;
  /** Audio and video share one, much smaller, line. */
  mediaGate: JobGate;
  /** Drawn and joined videos: minutes of work, one at a time, apart from the short lines. */
  heavyGate: JobGate;
  logger: WorkerLogger;
};

/** A job that has its slot; its bytes are still with the caller. */
export type AdmittedJob = {
  request: IncomingMessage;
  response: ServerResponse;
  reader: FrameReader;
  header: JobHeader;
  signal: AbortSignal;
};

export type WorkerOptions = {
  host: string;
  port: number;
  scratchRoot: string;
  executor: JobExecutor;
  logger: WorkerLogger;
};

export type RunningWorker = { port: number; close: () => Promise<void> };
