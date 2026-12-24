import { type FileJob, type FileJobResult, FileLossNote } from '@claw/shared-types';

import type { AssembleSettingValues } from './assemble.types';
import { jobClock } from './assemble-clock.utility';
import { renderFinal, renderParts } from './assemble-render.utility';
import { planAssembly } from './assemble-sources.utility';
import { readAssembleSpec } from './assemble-spec.utility';

/**
 * Read and check the spec, open every asset, then render: all refusals that need no encoding come
 * first, so a bad request never costs a minute of the worker.
 */
export async function runAssembleJob(
  job: FileJob,
  settings: AssembleSettingValues,
): Promise<FileJobResult> {
  const timed = jobClock(job);
  const read = await readAssembleSpec(timed(), settings);
  const plan = await planAssembly(timed, read, settings);
  const parts = await renderParts(timed, plan, settings, read.assets);
  const output = await renderFinal(timed, plan, settings, parts);
  return {
    ok: true,
    outputs: [output],
    lossNotes: [FileLossNote.QUALITY],
    ...(plan.notes.size > 0 && { info: { notes: [...plan.notes] } }),
  };
}
