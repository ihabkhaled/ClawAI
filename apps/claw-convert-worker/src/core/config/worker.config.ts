import { tmpdir } from 'node:os';

import { WORKER_DEFAULT_PORT } from '@claw/shared-convert';
import { z } from 'zod';

import { WORKER_DEFAULT_HOST } from '../constants/worker.constants';

/** Bootstrap values only. The worker has no secret, database or queue to configure. */
const workerConfigSchema = z.object({
  CONVERT_WORKER_HOST: z.string().min(1).default(WORKER_DEFAULT_HOST),
  CONVERT_WORKER_PORT: z.coerce.number().int().min(1).max(65_535).default(WORKER_DEFAULT_PORT),
  CONVERT_WORKER_SCRATCH_DIR: z.string().min(1).default(tmpdir()),
});

export function loadWorkerConfig(source: NodeJS.ProcessEnv = process.env): {
  host: string;
  port: number;
  scratchRoot: string;
} {
  const parsed = workerConfigSchema.parse(source);
  return {
    host: parsed.CONVERT_WORKER_HOST,
    port: parsed.CONVERT_WORKER_PORT,
    scratchRoot: parsed.CONVERT_WORKER_SCRATCH_DIR,
  };
}
