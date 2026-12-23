import {
  FileAction,
  type FileFormat,
  FileInputFamily,
  type FileOp,
  FileOpType,
  FilePasswordMode,
  resolveFileFormat,
} from '@claw/shared-types';

import type { ArchivedFile } from '../../chat-messages/types/archive-turn.types';
import type { ArchivedSources } from '../types/archived-source.types';
import type { FileRef, FileTurn } from '../types/file-turn.types';
import { spokenFormatOf } from './answer-words.utility';
import { familyOfFormat, formatOfFile, isFamily } from './file-format.utility';
import { routesFor } from './file-route.utility';

/** "Take out the csv and make it excel": work on a file that is still inside an archive. */
export function worksInsideArchive({ intent, sources }: FileTurn): boolean {
  const [only, ...more] = sources;
  const targets = targetsOf(intent.outputFormats);
  return (
    only?.fileId !== undefined &&
    more.length === 0 &&
    intent.action !== FileAction.CREATE &&
    isFamily(only, FileInputFamily.ARCHIVE) &&
    targets.length > 0 &&
    targets.every((format) => familyOfFormat(format) !== FileInputFamily.ARCHIVE)
  );
}

/** The request goes on with the file itself: what opened the archive is done. */
export function outsideArchive(turn: FileTurn, sources: FileRef[]): FileTurn {
  return {
    ...turn,
    sources,
    intent: { ...turn.intent, ops: turn.intent.ops.filter(isForTheFile) },
  };
}

/**
 * The files meant: named by name or by type, else those of the wanted type's own kind (a picture for
 * JPG), else the only one that can become it. Null when the archive engine has to look itself.
 */
export function archivedSources(
  { intent, request, sources: [archive] }: FileTurn,
  files: readonly ArchivedFile[],
  most: number,
): ArchivedSources | null {
  const targets = targetsOf(intent.outputFormats);
  const inside = files.flatMap(({ fileId, filename }): FileRef[] => {
    const format = formatOfFile(filename, undefined);
    return archive === undefined || format === null
      ? []
      : [{ handle: archive.handle, origin: archive.origin, fileId, name: filename, format }];
  });
  const ready = inside.filter(({ format }) => format !== null && targets.includes(format));
  const isAsItIs = targets.every((target) => ready.some(({ format }) => format === target));
  const isChanged =
    intent.changesWords === true ||
    intent.action === FileAction.EDIT ||
    intent.ops.some(isForTheFile);
  if (isAsItIs && !isChanged) {
    const named = [calledByName(request, ready), ready].find((some) => some.length > 0);
    const isByNumber = intent.ops.some((op) => op.type === FileOpType.ENTRIES);
    return isByNumber || named === undefined || named.length > most
      ? null
      : { kind: 'HAND_OVER', fileIds: named.flatMap(({ fileId }) => fileId ?? []) };
  }
  const able = inside.filter((ref) => targets.every((target) => canBecome(ref, target)));
  const named = namedIn(request, able, targets);
  const alike = able.filter(({ format }) =>
    targets.some((target) => format !== null && familyOfFormat(format) === familyOfFormat(target)),
  );
  const meant = [named, alike].find((some) => some.length > 0) ?? able;
  if (meant.length === 0) {
    return null;
  }
  const isSure = meant.length === 1 || (meant !== able && meant.length <= most);
  return isSure
    ? { kind: 'TAKE', sources: meant }
    : { kind: 'CHOOSE', names: meant.map(({ name }) => name) };
}

function targetsOf(names: readonly string[]): FileFormat[] {
  return names.flatMap((name) => resolveFileFormat(name) ?? []);
}

/** The lock of the archive and the choice of an entry are settled when the file is outside. */
function isForTheFile(op: FileOp): boolean {
  return (
    op.type !== FileOpType.ENTRIES &&
    (op.type !== FileOpType.PASSWORD || op.mode === FilePasswordMode.ADD)
  );
}

function canBecome(ref: FileRef, format: FileFormat): boolean {
  const ask = { action: FileAction.CONVERT, sources: [ref], format, ops: [] };
  return ref.format === format || routesFor(ask, undefined).routes.length > 0;
}

function calledByName(request: string, refs: readonly FileRef[]): FileRef[] {
  const words = request.toLowerCase();
  return refs.filter(({ name }) => words.includes(name.toLowerCase()));
}

/** The type asked for says nothing about which file is meant: "the csv as excel" means the CSV. */
function namedIn(
  request: string,
  refs: readonly FileRef[],
  targets: readonly FileFormat[],
): FileRef[] {
  const byName = calledByName(request, refs);
  if (byName.length > 0) {
    return byName;
  }
  const said = new Set(
    request
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .flatMap((word) => spokenFormatOf(word) ?? resolveFileFormat(word) ?? [])
      .filter((format) => !targets.includes(format)),
  );
  return refs.filter(({ format }) => format !== null && said.has(format));
}
