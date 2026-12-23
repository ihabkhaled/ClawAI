import type { FileAction } from './file-action.enum';
import type { FileEngineId } from './file-engine-id.enum';
import type { FileFormat } from './file-format.enum';
import type { FileInputFamily } from './file-input-family.enum';
import type { FileOpType } from './file-op.enum';
import type { FileOwnerService } from './file-owner-service.enum';
import type { FilePlanGate } from './file-plan-gate.enum';

export type FileCapability = {
  inputs: readonly FileInputFamily[];
  /** The exact source formats the engine reads; absent = every format of the families. */
  sources?: readonly FileFormat[];
  action: FileAction;
  outputs: readonly FileFormat[];
  /** The ops the row can run; absent = the row does not care. An op outside it is not this row. */
  ops?: readonly FileOpType[];
  /** The row answers only a request that carries this op (compare, mail merge, translate). */
  requiresOp?: FileOpType;
  /** Never picked by format alone, only when the query names the engine (text to a QR picture). */
  explicit?: true;
  engine: FileEngineId;
  owner: FileOwnerService;
  planGate: FilePlanGate;
  /** Build-plan slice that makes the row work. */
  slice: string;
};

export type FileCapabilityQuery = {
  input: FileInputFamily;
  action: FileAction;
  output: FileFormat;
  /** The source's own format. Pass it whenever it is known: a family is wider than an engine. */
  source?: FileFormat;
  ops?: readonly FileOpType[];
  /** Asks one engine: `ocr` for a scan, `image` for a QR code, `office-edit` for a cell edit. */
  engine?: FileEngineId;
};
