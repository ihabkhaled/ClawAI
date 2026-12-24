import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { type FileEngine, FileEngineId, FileErrorCode, FileFormat } from '@claw/shared-types';

/* oxlint-disable security/detect-non-literal-fs-filename -- test fixture, paths are the test job's own */
/** Upper-cases text. Enough to prove the path through the worker. */
export const fakeEngine: FileEngine = {
  id: FileEngineId.DATA,
  supports: (input, _op, output) => input === FileFormat.TXT && output === FileFormat.TXT,
  run: async (job) => {
    const [input] = job.inputs;
    if (input === undefined) {
      return { ok: false, errorCode: FileErrorCode.SOURCE_MISSING };
    }
    const text = await readFile(input.path, 'utf8');
    const target = path.join(job.scratchDir, 'out.txt');
    await writeFile(target, text.toUpperCase());
    return { ok: true, outputs: [{ path: target, format: FileFormat.TXT, bytes: 0 }] };
  },
};
