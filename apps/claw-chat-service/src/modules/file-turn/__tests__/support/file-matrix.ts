import {
  FILE_FORMAT_FAMILY,
  FileFilterComparator,
  FileFormat,
  type FileOp,
  FileOpType,
  FilePasswordMode,
  FileQuality,
} from '@claw/shared-types';

import { FileRefOrigin } from '../../enums/file-ref-origin.enum';
import type { FileRef } from '../../types/file-turn.types';

/** One valid value of every operation a request can carry. */
export const OPS: Readonly<Record<FileOpType, FileOp>> = {
  [FileOpType.PAGES]: { type: FileOpType.PAGES, ranges: [{ from: 1, to: 2 }] },
  [FileOpType.REORDER]: { type: FileOpType.REORDER, order: [2, 1] },
  [FileOpType.SPLIT]: { type: FileOpType.SPLIT },
  [FileOpType.ROTATE]: { type: FileOpType.ROTATE, degrees: 90 },
  [FileOpType.MERGE]: { type: FileOpType.MERGE },
  [FileOpType.TRIM]: { type: FileOpType.TRIM, startSec: 0, endSec: 5 },
  [FileOpType.RESIZE]: { type: FileOpType.RESIZE, width: 100 },
  [FileOpType.CROP]: { type: FileOpType.CROP, x: 0, y: 0, width: 10, height: 10 },
  [FileOpType.COMPRESS]: { type: FileOpType.COMPRESS, quality: FileQuality.LOW },
  [FileOpType.VOLUME]: { type: FileOpType.VOLUME, gainDb: 3 },
  [FileOpType.SPEED]: { type: FileOpType.SPEED, factor: 2 },
  [FileOpType.MUTE]: { type: FileOpType.MUTE },
  [FileOpType.FRAMES]: { type: FileOpType.FRAMES, atSec: 1 },
  [FileOpType.ENTRIES]: { type: FileOpType.ENTRIES, include: [1] },
  [FileOpType.COLUMNS]: { type: FileOpType.COLUMNS, keep: [1] },
  [FileOpType.SHEETS]: { type: FileOpType.SHEETS, keep: [1] },
  [FileOpType.FILTER]: {
    ...{ type: FileOpType.FILTER, column: 1, value: 5 },
    comparator: Object.values(FileFilterComparator)[0] as FileFilterComparator,
  },
  [FileOpType.SORT]: { type: FileOpType.SORT, column: 1 },
  [FileOpType.DEDUPE]: { type: FileOpType.DEDUPE },
  [FileOpType.TRANSLATE]: { type: FileOpType.TRANSLATE, targetLanguage: 'fr' },
  [FileOpType.COMPARE]: { type: FileOpType.COMPARE },
  [FileOpType.MAIL_MERGE]: { type: FileOpType.MAIL_MERGE },
  [FileOpType.PASSWORD]: {
    ...{ type: FileOpType.PASSWORD, passwordRef: 'SECRET_1' },
    mode: FilePasswordMode.ADD,
  },
  [FileOpType.METADATA]: { type: FileOpType.METADATA, keep: false },
  [FileOpType.PAGE_NUMBERS]: { type: FileOpType.PAGE_NUMBERS },
  [FileOpType.WATERMARK]: { type: FileOpType.WATERMARK, text: 'draft' },
};

/** Every operation alone, and the ones people add to anything else next to each other one. */
export function opSets(): FileOp[][] {
  const all = Object.values(OPS);
  const added = [OPS.password, OPS.compress, OPS.pages, OPS.merge, OPS.translate];
  const pairs = added.flatMap((extra, index) =>
    all.filter((op) => !added.slice(0, index + 1).includes(op)).map((op) => [op, extra]),
  );
  return [[], ...all.map((op) => [op]), ...pairs];
}

export const FORMATS: readonly FileFormat[] = Object.values(FileFormat);

export function storedRef(format: FileFormat | null, position = 1): FileRef {
  const ending = format ?? 'xyz';
  return {
    handle: `ATT${String(position)}` as FileRef['handle'],
    name: `source-${String(position)}.${ending}`,
    fileId: `up-${String(position)}`,
    format,
    origin: FileRefOrigin.NOW,
  };
}

const text = (handle: 'PASTE' | 'THREAD', words: string): FileRef => ({
  ...{ handle, name: handle, text: words, format: null },
  origin: FileRefOrigin.NOW,
});

/** What a request can be about: nothing, one file of each type, words, and several files. */
export function sourceSets(): FileRef[][] {
  const readable = FORMATS.filter((format) => Object.hasOwn(FILE_FORMAT_FAMILY, format));
  const pair = (left: FileFormat, right: FileFormat): FileRef[] => [
    storedRef(left, 1),
    storedRef(right, 2),
  ];
  return [
    [],
    ...readable.map((format) => [storedRef(format)]),
    [storedRef(null)],
    [text('THREAD', 'A report about the sea.')],
    [text('THREAD', '| a | b |\n| -- | -- |\n| 1 | 2 |')],
    [text('PASTE', 'name,age\nAli,30\nSara,25')],
    [text('PASTE', '{"a":1}')],
    ...readable.map((format) => pair(format, format)),
    pair(FileFormat.PDF, FileFormat.JPG),
    pair(FileFormat.DOCX, FileFormat.PDF),
    pair(FileFormat.DOCX, FileFormat.XLSX),
    pair(FileFormat.XLSX, FileFormat.CSV),
    pair(FileFormat.JPG, FileFormat.MP3),
    pair(FileFormat.MP4, FileFormat.SRT),
    pair(FileFormat.MP3, FileFormat.MP4),
    pair(FileFormat.TXT, FileFormat.ZIP),
    [...pair(FileFormat.DOCX, FileFormat.PNG), storedRef(null, 3)],
    [1, 2, 3].map((position) => storedRef(FileFormat.PDF, position)),
  ];
}
