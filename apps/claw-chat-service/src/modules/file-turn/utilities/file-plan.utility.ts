import {
  FILE_FORMAT_SAME,
  FileAction,
  FileFormat,
  FileInputFamily,
  FileMissing,
  type FileOp,
  FileOpType,
  FilePasswordMode,
  FileQuality,
  resolveFileFormat,
} from '@claw/shared-types';

import {
  DATA_FAMILIES,
  DRAWN_AS_PNG,
  READ_ONLY_FORMATS,
  REWRITTEN_FORMATS,
} from '../constants/file-lane.constants';
import { MERGES_ALONE, TABLE_EDIT_FORMATS } from '../constants/file-route.constants';
import { OFFICE_EDIT_FORMATS, WRITER_EDITABLE_FORMATS } from '../constants/file-turn.constants';
import { SEARCHABLE_PATTERN } from '../constants/searchable-scan.constants';
import { FileRefOrigin } from '../enums/file-ref-origin.enum';
import type { FilePlanAnswer } from '../types/file-plan.types';
import type { FileRef, FileTurn } from '../types/file-turn.types';
import { familyOfFormat, familyOfRef, isFamily } from './file-format.utility';
import { routeText } from './file-route-reply.utility';
import { fileTurnText } from './file-turn-reply.utility';
import { passwordStillNeeded } from './password-answer.utility';

/** Names every format, fills what the user left open, and says which defaults were taken. */
export function makeFilePlan(turn: FileTurn): FilePlanAnswer {
  const { intent, locale } = turn;
  const has = (type: FileOpType): boolean => intent.ops.some((op) => op.type === type);
  if (needsTwo(turn)) {
    return { kind: 'ASK', key: 'askTwo', missing: FileMissing.SOURCE };
  }
  const sources = has(FileOpType.COMPARE) ? olderFirst(turn.sources) : turn.sources;
  const notes = usedEarlierNote(turn);
  const formats: FileFormat[] = [];
  for (const name of intent.outputFormats) {
    const format = name === FILE_FORMAT_SAME ? sameAs(sources[0]) : resolveFileFormat(name);
    if (format === null) {
      return name === FILE_FORMAT_SAME
        ? { kind: 'ASK', key: 'askFormat', missing: FileMissing.FORMAT }
        : { kind: 'UNSUPPORTED', format: name };
    }
    // A drawing made from words has one picture type; the asked one is named as not made.
    if (sources.length === 0 && DRAWN_AS_PNG.has(format)) {
      notes.push(fileTurnText('notMade', locale, { format: format.toUpperCase() }));
      formats.push(FileFormat.PNG);
    } else {
      formats.push(format);
    }
  }
  if (formats.length === 0) {
    const chosen = defaultFormat(turn, sources);
    if (chosen === null) {
      return { kind: 'ASK', key: 'askFormat', missing: FileMissing.FORMAT };
    }
    formats.push(chosen.format);
    if (chosen.say) {
      notes.push(fileTurnText('defaultFormat', locale, { format: chosen.format.toUpperCase() }));
    }
  }
  const missing = missingValue(turn, formats);
  if (missing !== null) {
    return missing;
  }
  const { ops, said } = completeOps(turn, sources, formats);
  return {
    kind: 'PLAN',
    plan: {
      ...{ formats: [...new Set(formats)], ops, sources, notes: [...notes, ...said] },
      ...(intent.changesWords === true ? { rewords: true as const } : {}),
      ...(asksForSearchable(turn) ? { searchable: true as const } : {}),
    },
  };
}

/** Comparing, filling letters and joining need a second file; a workbook joins its own sheets. */
function needsTwo({ intent, sources }: FileTurn): boolean {
  const [only, ...more] = sources;
  const joinsAlone =
    only === undefined || intent.action === FileAction.ARCHIVE || isFamily(only, ...MERGES_ALONE);
  const pairs = intent.ops.some(
    ({ type }) =>
      type === FileOpType.COMPARE ||
      type === FileOpType.MAIL_MERGE ||
      (type === FileOpType.MERGE && !joinsAlone),
  );
  return pairs && more.length === 0;
}

/** The first file is the old side: one from earlier in the chat before one attached now. */
function olderFirst(sources: readonly FileRef[]): FileRef[] {
  const age = (ref: FileRef): number => {
    const position = Number(/\d+$/u.exec(ref.handle)?.[0] ?? 0);
    // FILE2 is older than FILE1; ATT1 was put before ATT2.
    return ref.origin === FileRefOrigin.EARLIER ? -position : position;
  };
  return [...sources].sort((left, right) => age(left) - age(right));
}

function usedEarlierNote(turn: FileTurn): string[] {
  const [only] = turn.sources;
  const mine = turn.sources.some((ref) => ref.origin === FileRefOrigin.NOW);
  return only === undefined || mine || only.text !== undefined
    ? []
    : [fileTurnText('usedEarlier', turn.locale, { name: only.name })];
}

function sameAs(ref: FileRef | undefined): FileFormat | null {
  const format = ref?.format ?? null;
  if (format === null) {
    return ref?.text === undefined ? null : FileFormat.MD;
  }
  return READ_ONLY_FORMATS.has(format) ? FileFormat.JPG : format;
}

function defaultFormat(
  turn: FileTurn,
  sources: readonly FileRef[],
): { format: FileFormat; say: boolean } | null {
  const { intent } = turn;
  const has = (type: FileOpType): boolean => intent.ops.some((op) => op.type === type);
  if (has(FileOpType.COMPARE)) {
    const tables = sources.every((ref) => isFamily(ref, ...DATA_FAMILIES));
    return { format: tables ? FileFormat.XLSX : FileFormat.DOCX, say: true };
  }
  if (has(FileOpType.MAIL_MERGE) || intent.action === FileAction.ARCHIVE) {
    return { format: FileFormat.ZIP, say: true };
  }
  if (intent.action === FileAction.CREATE) {
    return { format: FileFormat.PDF, say: true };
  }
  if (intent.action === FileAction.EDIT || intent.action === FileAction.FETCH) {
    const same = sameAs(sources[0]);
    return same === null ? null : { format: same, say: same !== sources[0]?.format };
  }
  return null;
}

function missingValue(turn: FileTurn, formats: readonly FileFormat[]): FilePlanAnswer | null {
  const { intent, sources } = turn;
  const lock = passwordStillNeeded(turn);
  if (lock !== undefined) {
    const key = lock.mode === FilePasswordMode.ADD ? 'askNewPassword' : 'askPassword';
    return { kind: 'ASK_PASSWORD', key };
  }
  const translate = intent.ops.find((op) => op.type === FileOpType.TRANSLATE);
  if (translate?.type === FileOpType.TRANSLATE && !translate.targetLanguage) {
    return { kind: 'ASK', key: 'askLanguage', missing: FileMissing.VALUE };
  }
  return namesNoChange(turn, sources[0], formats) && sources.length === 1
    ? { kind: 'ASK', key: 'askValue', missing: FileMissing.VALUE }
    : null;
}

function asksForSearchable({ intent, request }: Pick<FileTurn, 'intent' | 'request'>): boolean {
  return intent.action !== FileAction.CREATE && SEARCHABLE_PATTERN.test(request);
}

/** The same file in the same type with nothing said about what is to be different. */
function namesNoChange(
  { intent, request }: FileTurn,
  first: FileRef | undefined,
  formats: readonly FileFormat[],
): boolean {
  const same =
    intent.ops.length === 0 &&
    intent.changesWords !== true &&
    !asksForSearchable({ intent, request }) &&
    first?.format !== undefined &&
    first.format !== null &&
    formats.every((format) => format === first.format);
  if (!same || first === undefined) {
    return false;
  }
  // The archive step could not do it, so handing back the same archive would only look like work.
  const repacked = intent.action === FileAction.ARCHIVE && isFamily(first, FileInputFamily.ARCHIVE);
  const writable = formats.every(
    (format) =>
      OFFICE_EDIT_FORMATS.has(format) ||
      TABLE_EDIT_FORMATS.has(format) ||
      WRITER_EDITABLE_FORMATS.has(format) ||
      REWRITTEN_FORMATS.has(format) ||
      format === FileFormat.ZIP,
  );
  return repacked || (intent.action === FileAction.EDIT && !writable);
}

function isSubtitledClip(sources: readonly FileRef[]): boolean {
  const has = (family: FileInputFamily): boolean => sources.some((ref) => isFamily(ref, family));
  return sources.length === 2 && has(FileInputFamily.VIDEO) && has(FileInputFamily.SUBTITLE);
}

function completeOps(
  turn: FileTurn,
  sources: readonly FileRef[],
  formats: readonly FileFormat[],
): { ops: FileOp[]; said: string[] } {
  const said: string[] = [];
  const ops = turn.intent.ops.map((op): FileOp => {
    if (
      op.type !== FileOpType.COMPRESS ||
      op.targetBytes !== undefined ||
      op.quality !== undefined
    ) {
      return op;
    }
    said.push(fileTurnText('mediumQuality', turn.locale));
    return { ...op, quality: FileQuality.MEDIUM };
  });
  if (
    isSubtitledClip(sources) &&
    formats.every((format) => familyOfFormat(format) === FileInputFamily.VIDEO)
  ) {
    // The engine lays the lines into the clip by itself; joining is for clips.
    said.push(routeText('subtitleTrack', turn.locale));
    return { ops: ops.filter((op) => op.type !== FileOpType.MERGE), said };
  }
  const joins = ops.some((op) => op.type === FileOpType.MERGE);
  const pictures = sources.filter((ref) => familyOfRef(ref) === FileInputFamily.IMAGE);
  const documents = sources.filter((ref) => familyOfRef(ref) === FileInputFamily.PDF);
  const oneDocument =
    sources.length > 1 &&
    formats.every((format) => format === FileFormat.PDF) &&
    // "a summary of these two PDFs" is a new file, not the two behind each other.
    (pictures.length === sources.length ||
      (documents.length === sources.length && turn.intent.action !== FileAction.CREATE));
  const oneTable =
    sources.length > 1 &&
    turn.intent.action === FileAction.EDIT &&
    formats.length === 1 &&
    sources.every((ref) => isFamily(ref, ...DATA_FAMILIES));
  if ((oneDocument || oneTable) && !joins && ops.length === 0) {
    said.push(fileTurnText('oneFile', turn.locale));
    ops.push({ type: FileOpType.MERGE });
  }
  return { ops, said };
}
