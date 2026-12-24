import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { defaultJobSettings, jobLimitsFor } from '@claw/shared-convert';
import type { FileEngineId, FileFormat, FileJob, FileJobInput, FileOp } from '@claw/shared-types';

/**
 * For engine tests: a real FileJob with its own scratch directory and the default limits. Call
 * `dispose` in `afterEach`. Never import this from production code (it is left out of the build).
 */
export async function testJob(options: {
  engine: FileEngineId;
  inputs: readonly { format: FileFormat; content: Buffer | string }[];
  outputFormat: FileFormat;
  ops?: readonly FileOp[];
}): Promise<{ job: FileJob; dispose: () => Promise<void> }> {
  const root = await mkdtemp(path.join(tmpdir(), 'claw-engine-test-'));
  const inputs: FileJobInput[] = [];
  for (const [index, input] of options.inputs.entries()) {
    const target = path.join(root, `in-${String(index)}.${input.format}`);
    await writeFile(target, input.content);
    inputs.push({ path: target, format: input.format, bytes: (await stat(target)).size });
  }
  const scratchDir = await mkdtemp(path.join(root, 'work-'));
  return {
    job: {
      inputs,
      outputFormat: options.outputFormat,
      ops: options.ops ?? [],
      scratchDir,
      limits: jobLimitsFor(options.engine, defaultJobSettings()),
      signal: new AbortController().signal,
    },
    dispose: () => rm(root, { recursive: true, force: true }),
  };
}
