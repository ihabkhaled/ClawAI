import type { FileCapability } from '../capability.types';
import type { FileAction } from '../file-action.enum';
import { FILE_FORMAT_FAMILY } from '../file-format.constants';
import type { FileFormat } from '../file-format.enum';
import type { FileInputFamily } from '../file-input-family.enum';
import { FileOwnerService } from '../file-owner-service.enum';
import { FilePlanGate } from '../file-plan-gate.enum';

type WorkerRow = Pick<
  FileCapability,
  'engine' | 'explicit' | 'ops' | 'outputs' | 'requiresOp' | 'slice'
> & { sources: readonly FileFormat[] };

export function familiesOf(formats: readonly FileFormat[]): FileInputFamily[] {
  const wanted: ReadonlySet<string> = new Set(formats);
  const families = Object.entries(FILE_FORMAT_FAMILY).flatMap(([format, family]) =>
    wanted.has(format) ? [family] : [],
  );
  return [...new Set(families)];
}

/** One row per action for the convert worker. The families follow from the formats it reads. */
export function workerRows(actions: readonly FileAction[], row: WorkerRow): FileCapability[] {
  return actions.map((action) => ({
    ...row,
    action,
    inputs: familiesOf(row.sources),
    owner: FileOwnerService.CONVERT_WORKER,
    planGate: FilePlanGate.FILE_TRANSFORM,
  }));
}
