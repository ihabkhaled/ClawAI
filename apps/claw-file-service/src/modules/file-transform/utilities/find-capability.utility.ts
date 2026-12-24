import {
  type FileCapability,
  type FileEngineId,
  FileErrorCode,
  type FileFormat,
  FileOwnerService,
  findFileCapability,
  supportedOutputFormats,
} from '@claw/shared-types';

import type { FileTransformDto } from '../dto/file-transform.dto';
import type { TransformRefusal } from '../types/file-transform.types';
import { formatFamily } from './format-lookup.utility';
import { refuse } from './transform-refusal.utility';

/**
 * The engine that does this, or why none does. Any source may match the row: a mail merge or a form
 * is given its template and its table in either order, and the engine judges the rest.
 */
export function engineFor(
  request: Pick<FileTransformDto, 'action' | 'engine' | 'ops'>,
  sourceFormats: readonly FileFormat[],
  output: FileFormat,
  enabled: ReadonlySet<FileEngineId>,
): FileEngineId | TransformRefusal {
  const { action, engine } = request;
  const ops = request.ops.map((op) => op.type);
  const find = (engines?: ReadonlySet<FileEngineId>): FileCapability | null | undefined =>
    sourceFormats
      .map((source) => {
        const input = formatFamily(source);
        return input && findFileCapability({ input, source, action, output, ops, engine }, engines);
      })
      .find((row) => row?.owner === FileOwnerService.CONVERT_WORKER);
  const row = find(enabled);
  if (row) {
    return row.engine;
  }
  if (find()) {
    return refuse(FileErrorCode.ENGINE_UNAVAILABLE);
  }
  const isReadable = sourceFormats.some((source) => {
    const input = formatFamily(source);
    return input && supportedOutputFormats(input, action, enabled, source).length > 0;
  });
  return isReadable
    ? refuse(FileErrorCode.UNSUPPORTED_FORMAT, { format: output })
    : refuse(FileErrorCode.UNSUPPORTED_SOURCE, { format: sourceFormats[0] ?? '' });
}
