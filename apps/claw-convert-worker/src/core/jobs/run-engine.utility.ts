import { FileErrorCode, type FileJobResult } from '@claw/shared-types';

import type { EngineLoaders, JobSpec } from '../types/job.types';

/**
 * Loads the one engine the job needs, checks it takes every input with the first op (the engine
 * checks the rest), and runs it. Never throws.
 */
export async function runEngine(
  loaders: EngineLoaders,
  spec: JobSpec,
  workDir: string,
  signal: AbortSignal,
): Promise<FileJobResult> {
  const load = loaders.get(spec.engine);
  if (load === undefined) {
    return { ok: false, errorCode: FileErrorCode.ENGINE_UNAVAILABLE };
  }
  try {
    const engine = await load(spec.settings);
    const op = spec.ops[0] ?? null;
    if (!spec.inputs.every((input) => engine.supports(input.format, op, spec.outputFormat))) {
      return { ok: false, errorCode: FileErrorCode.UNSUPPORTED_FORMAT };
    }
    return await engine.run({
      inputs: spec.inputs,
      outputFormat: spec.outputFormat,
      ops: spec.ops,
      scratchDir: workDir,
      limits: spec.limits,
      signal,
      ...(spec.secrets && { secrets: new Map(Object.entries(spec.secrets)) }),
      ...(spec.locale !== undefined && { locale: spec.locale }),
    });
  } catch {
    return { ok: false, errorCode: FileErrorCode.CONVERSION_FAILED };
  }
}
