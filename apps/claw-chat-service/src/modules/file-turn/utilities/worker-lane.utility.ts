import {
  FILE_FORMAT_FAMILY,
  type FileAction,
  FileEngineId,
  FileFormat,
  FileInputFamily,
  FileOpType,
  FileOwnerService,
  findFileCapability,
} from '@claw/shared-types';

import { ARCHIVE_FORMATS } from '../constants/file-lane.constants';
import { BATCH_ENGINES, PAIR_ENGINES } from '../constants/file-route.constants';
import { FileLane } from '../enums/file-lane.enum';
import type { Engines, WorkerLane } from '../types/file-plan.types';
import type { LaneAsk } from '../types/file-route.types';
import type { FileRef } from '../types/file-turn.types';
import { familyOfRef, isFamily } from './file-format.utility';
import { pastedDataFormat } from './pasted-text.utility';

/** One engine that reads every source and runs every operation, or null. */
export function workerLane(
  actions: ReadonlySet<FileAction>,
  { sources, format, ops }: LaneAsk,
  engines: Engines,
): WorkerLane | null {
  const types = ops.map((op) => op.type);
  for (const action of actions) {
    for (const ref of sources) {
      const row = findRow(ref, action, format, types, engines);
      if (
        row?.owner === FileOwnerService.CONVERT_WORKER &&
        takesTogether(row.engine, sources, types) &&
        sources.every(
          (other) =>
            findRow(other, action, format, types, engines, row.engine) !== null ||
            isBesides(row.engine, other, sources),
        )
      ) {
        return { lane: FileLane.TRANSFORM, action };
      }
    }
  }
  return null;
}

function findRow(
  ref: FileRef,
  action: FileAction,
  output: FileFormat,
  ops: readonly FileOpType[],
  engines: Engines,
  engine?: FileEngineId,
): ReturnType<typeof findFileCapability> {
  const words = ref.text === undefined ? null : (pastedDataFormat(ref.text) ?? FileFormat.TXT);
  // Anything can be packed, a type without a name here included.
  const source = words ?? ref.format ?? (ARCHIVE_FORMATS.has(output) ? FileFormat.TXT : null);
  if (source === null) {
    return null;
  }
  const input =
    words === null ? familyOfRef(ref) : (Reflect.get(FILE_FORMAT_FAMILY, words) as FileInputFamily);
  const query = { input, source, action, output, ops };
  return findFileCapability(engine === undefined ? query : { ...query, engine }, engines);
}

function takesTogether(
  engine: FileEngineId,
  sources: readonly FileRef[],
  ops: readonly FileOpType[],
): boolean {
  if (PAIR_ENGINES.has(engine)) {
    return sources.length === 2;
  }
  // The subtitle rows of the sound engine read one text.
  const subtitles = sources.some(
    (ref) => !isFamily(ref, FileInputFamily.AUDIO, FileInputFamily.VIDEO),
  );
  const batch = BATCH_ENGINES.has(engine) && !(engine === FileEngineId.AUDIO && subtitles);
  return sources.length === 1 || batch || ops.includes(FileOpType.MERGE);
}

/** What the video engine takes next to its own input: sound under photos, subtitles on a clip. */
function isBesides(engine: FileEngineId, ref: FileRef, sources: readonly FileRef[]): boolean {
  if (engine !== FileEngineId.VIDEO) {
    return false;
  }
  const count = (family: FileInputFamily): number =>
    sources.filter((other) => isFamily(other, family)).length;
  return count(FileInputFamily.VIDEO) > 0
    ? isFamily(ref, FileInputFamily.SUBTITLE, FileInputFamily.IMAGE)
    : isFamily(ref, FileInputFamily.AUDIO) && count(FileInputFamily.AUDIO) === 1;
}
