import type { FileCapability, FileCapabilityQuery } from './capability.types';
import type { FileAction } from './file-action.enum';
import type { FileEngineId } from './file-engine-id.enum';
import { FILE_FORMAT_ALIASES } from './file-format.constants';
import { FileFormat } from './file-format.enum';
import type { FileInputFamily } from './file-input-family.enum';
import { FILE_CAPABILITY_MATRIX } from './matrix';

const FILE_FORMATS: ReadonlySet<string> = new Set(Object.values(FileFormat));

/** A canonical format, or null for anything unsupported. Accepts ".JPEG", "yml", "tgz". */
export function resolveFileFormat(value: string): FileFormat | null {
  const name = value.trim().toLowerCase().replace(/^\./u, '');
  return FILE_FORMATS.has(name) ? (name as FileFormat) : (FILE_FORMAT_ALIASES.get(name) ?? null);
}

function readsSource(row: FileCapability, query: FileCapabilityQuery): boolean {
  const readable = query.source === undefined || (row.sources?.includes(query.source) ?? true);
  return row.inputs.includes(query.input) && readable;
}

function runsOps(row: FileCapability, asked: FileCapabilityQuery['ops'] = []): boolean {
  const required = row.requiresOp === undefined || asked.includes(row.requiresOp);
  return required && asked.every((op) => row.ops?.includes(op) ?? true);
}

function isAskedEngine(row: FileCapability, engine: FileEngineId | undefined): boolean {
  return engine === undefined ? row.explicit !== true : row.engine === engine;
}

/**
 * The first matching row, or null = refuse. Pass `enabled` (the engines that are deployed and
 * switched on) so a row for an absent engine is never treated as support.
 */
export function findFileCapability(
  query: FileCapabilityQuery,
  enabled?: ReadonlySet<FileEngineId>,
): FileCapability | null {
  const row = FILE_CAPABILITY_MATRIX.find(
    (capability) =>
      capability.action === query.action &&
      capability.outputs.includes(query.output) &&
      readsSource(capability, query) &&
      runsOps(capability, query.ops) &&
      isAskedEngine(capability, query.engine) &&
      (enabled === undefined || enabled.has(capability.engine)),
  );
  return row ?? null;
}

/** What can be offered instead when a request is refused. Pass `source` when it is known. */
export function supportedOutputFormats(
  input: FileInputFamily,
  action: FileAction,
  enabled?: ReadonlySet<FileEngineId>,
  source?: FileFormat,
): FileFormat[] {
  const outputs = FILE_CAPABILITY_MATRIX.filter(
    (capability) =>
      capability.action === action &&
      capability.inputs.includes(input) &&
      (source === undefined || (capability.sources?.includes(source) ?? true)) &&
      capability.requiresOp === undefined &&
      capability.explicit !== true &&
      (enabled === undefined || enabled.has(capability.engine)),
  ).flatMap((capability) => capability.outputs);
  return [...new Set(outputs)];
}
