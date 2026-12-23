import type { FileCapability } from '../capability.types';
import { FileAction } from '../file-action.enum';
import { FileEngineId } from '../file-engine-id.enum';
import { FileFormat } from '../file-format.enum';
import { FileOpType } from '../file-op.enum';
import { workerRows } from './worker-row.utility';

const ARCHIVES = [
  FileFormat.ZIP,
  FileFormat.SEVEN_Z,
  FileFormat.TAR,
  FileFormat.TAR_GZ,
  FileFormat.GZ,
  FileFormat.RAR,
];
/** Documents that are a ZIP inside. They are opened only when the user names entries. */
const CONTAINERS = [
  FileFormat.DOCX,
  FileFormat.XLSX,
  FileFormat.PPTX,
  FileFormat.ODT,
  FileFormat.ODS,
  FileFormat.ODP,
  FileFormat.EPUB,
];
const TARS = [FileFormat.TAR, FileFormat.TAR_GZ];
const EXTRACTED = Object.values(FileFormat).filter((format) => !ARCHIVES.includes(format));

const PACK_OPS = [FileOpType.MERGE, FileOpType.ENTRIES, FileOpType.COMPRESS, FileOpType.METADATA];
/** What a password can protect, and what one can open. */
const LOCKABLE = [FileFormat.ZIP, FileFormat.SEVEN_Z];
const row = (
  actions: readonly FileAction[],
  rest: Omit<Parameters<typeof workerRows>[1], 'engine' | 'slice'>,
): FileCapability[] => workerRows(actions, { engine: FileEngineId.ARCHIVE, slice: 'S15', ...rest });

/** Packing any file, a listing of what is inside (JSON), and taking entries out as themselves. */
export const ARCHIVE_CAPABILITIES: readonly FileCapability[] = [
  ...row([FileAction.ARCHIVE], {
    sources: Object.values(FileFormat),
    outputs: LOCKABLE,
    ops: [...PACK_OPS, FileOpType.PASSWORD],
  }),
  ...row([FileAction.ARCHIVE], {
    sources: Object.values(FileFormat),
    outputs: TARS,
    ops: PACK_OPS,
  }),
  ...row([FileAction.CONVERT], {
    sources: ARCHIVES,
    outputs: LOCKABLE,
    ops: [...PACK_OPS, FileOpType.PASSWORD],
  }),
  ...row([FileAction.CONVERT], { sources: ARCHIVES, outputs: TARS, ops: PACK_OPS }),
  ...row([FileAction.ARCHIVE, FileAction.CONVERT], {
    sources: ARCHIVES,
    outputs: EXTRACTED,
    ops: [FileOpType.ENTRIES],
  }),
  // A locked archive opened with the password the user gave.
  ...row([FileAction.ARCHIVE, FileAction.CONVERT], {
    sources: LOCKABLE,
    outputs: [...TARS, ...EXTRACTED],
    ops: [FileOpType.ENTRIES, FileOpType.PASSWORD],
    requiresOp: FileOpType.PASSWORD,
  }),
  ...row([FileAction.ARCHIVE, FileAction.CONVERT], {
    sources: CONTAINERS,
    outputs: EXTRACTED,
    ops: [FileOpType.ENTRIES],
    requiresOp: FileOpType.ENTRIES,
  }),
];
