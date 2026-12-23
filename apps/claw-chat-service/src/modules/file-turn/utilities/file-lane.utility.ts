import {
  FILE_FORMAT_FAMILY,
  FileAction,
  FileEngineId,
  FileFormat,
  FileInputFamily,
  FileOpType,
  findFileCapability,
  supportedOutputFormats,
} from '@claw/shared-types';

import {
  ARCHIVE_FORMATS,
  DESIGNED_FAMILIES,
  DRAWN_FORMATS,
  LAID_OUT_FORMATS,
  LINK_TEXT_FORMATS,
  MARKDOWN_NICHE_FORMATS,
  MOVING_FORMATS,
  PASTED_DATA_OUTPUTS,
  PERCEIVED_FAMILIES,
  READABLE_FAMILIES,
  REWRITTEN_FORMATS,
  TABLE_FORMATS,
  TEXT_RENDER_KINDS,
  WRITER_KINDS,
  WRITTEN_AS_JSON_FORMATS,
} from '../constants/file-lane.constants';
import {
  NEW_CONTENT_OPS,
  SHEET_FORMATS,
  TABLE_EDIT_FORMATS,
  WRITER_OPS,
} from '../constants/file-route.constants';
import { OFFICE_EDIT_FORMATS, WRITER_EDITABLE_FORMATS } from '../constants/file-turn.constants';
import { FileGenerationKind } from '../enums/file-generation-kind.enum';
import { FileLane } from '../enums/file-lane.enum';
import type { Engines, FileLaneChoice } from '../types/file-plan.types';
import type { LaneAsk, LaneOffer } from '../types/file-route.types';
import type { FileRef } from '../types/file-turn.types';
import { familyOfRef, isFamily, isProgramEdited } from './file-format.utility';
import { hasTable, pastedDataFormat } from './pasted-text.utility';
import { workerLane } from './worker-lane.utility';

/**
 * The lanes that could make this format out of the sources, best first. Each says for itself which
 * operations it can carry out on every one of them. The capability matrix decides, never a model.
 */
export function laneOffers(ask: LaneAsk, engines: Engines): LaneOffer[] {
  const { action, sources, format, ops } = ask;
  const [first, ...more] = sources;
  if (first === undefined) {
    return [written(format, NEW_CONTENT_OPS)];
  }
  if (first.text !== undefined && more.length === 0) {
    return textOffers(ask, first.text, engines);
  }
  if (ask.searchable === true && format === FileFormat.PDF && sources.every(isPicture)) {
    return [readScan()];
  }
  const isCopy = ask.rewords === true && action !== FileAction.CREATE;
  if (isCopy && more.length === 0 && isRewritten(first, format)) {
    return [written(format, WRITER_OPS, DESIGNED_FAMILIES.has(familyOfRef(first)))];
  }
  if (ops.some((op) => op.type === FileOpType.TRANSLATE) && !isNewText(ask)) {
    return more.length === 0 ? translateOffers(first, format) : [];
  }
  if (action === FileAction.CREATE) {
    return createOffers(ask, engines);
  }
  const worker = workerOffer(ask, engines);
  if (more.length > 0) {
    return [worker];
  }
  if (format !== first.format) {
    return [worker, ...storedTextOffers(first, format)];
  }
  if (ops.length === 0) {
    return [only(sameFormatLane(ask, first, worker.choose([])))];
  }
  const words = action === FileAction.EDIT && WRITER_EDITABLE_FORMATS.has(format);
  return [worker, ...(words ? [written(format, WRITER_OPS)] : []), only({ lane: FileLane.SAME })];
}

function isPicture(ref: FileRef): boolean {
  return ref.text === undefined && isFamily(ref, FileInputFamily.PDF, FileInputFamily.IMAGE);
}

/** The same pages with their text under them. Nothing else asked for is done by that engine. */
function readScan(): LaneOffer {
  const scan = { action: FileAction.CONVERT, engine: FileEngineId.OCR } as const;
  return { choose: (ops) => (ops.length === 0 ? { lane: FileLane.TRANSFORM, ...scan } : null) };
}

/** Something new in another language: "summarise it in Arabic". */
function isNewText({ action, rewords }: LaneAsk): boolean {
  return action === FileAction.CREATE && rewords === true;
}

/** Its words can only be changed by writing the whole file again. */
export function isRewritten(ref: FileRef, format: FileFormat): boolean {
  const drawn = DRAWN_FORMATS.has(format) || ARCHIVE_FORMATS.has(format);
  return (
    ref.text === undefined &&
    READABLE_FAMILIES.has(familyOfRef(ref)) &&
    !isProgramEdited(ref) &&
    !drawn &&
    writeLane(format).lane === FileLane.WRITE
  );
}

/** What the user can have instead, likeliest first. */
export function offeredFormats(
  ref: FileRef | undefined,
  asked: FileFormat | null,
  engines: Engines,
): FileFormat[] {
  return nearestFirst(ref === undefined ? [...WRITER_KINDS.keys()] : makeable(ref, engines), asked);
}

/** Someone who asked for ODP is helped more by PPTX than by TXT. */
function nearestFirst(formats: readonly FileFormat[], asked: FileFormat | null): FileFormat[] {
  const family = (format: FileFormat): unknown => Reflect.get(FILE_FORMAT_FAMILY, format);
  const near = formats.filter((format) => asked !== null && family(format) === family(asked));
  return [...near, ...formats.filter((format) => !near.includes(format))];
}

function makeable(ref: FileRef, engines: Engines): FileFormat[] {
  const family = familyOfRef(ref);
  const source = ref.format ?? undefined;
  const converted = supportedOutputFormats(family, FileAction.CONVERT, engines, source);
  const read = READABLE_FAMILIES.has(family) ? [...LINK_TEXT_FORMATS.keys()] : [];
  return [...new Set([...converted, ...read])].filter((format) => format !== ref.format);
}

/** A lane that takes no operation at all. */
function only(choice: FileLaneChoice, relays = false): LaneOffer {
  return {
    choose: (ops) => (ops.length === 0 && choice.lane !== FileLane.NONE ? choice : null),
    ...(relays ? { relays: true as const } : {}),
  };
}

function written(
  format: FileFormat,
  follows: ReadonlySet<FileOpType>,
  layoutLost = false,
): LaneOffer {
  const lane = writeLane(format);
  const choice = layoutLost && lane.lane === FileLane.WRITE ? { ...lane, layoutLost } : lane;
  return {
    choose: (ops) =>
      choice.lane !== FileLane.NONE && ops.every((op) => follows.has(op.type)) ? choice : null,
    relays: true,
    written: true,
  };
}

function workerOffer(ask: LaneAsk, engines: Engines): LaneOffer {
  const { action, sources, format } = ask;
  // "edit" and "convert" are one thing to a person; packing is asked with either word, and several
  // files in a ZIP are packed.
  const packs = ARCHIVE_FORMATS.has(format) ? [FileAction.ARCHIVE] : [];
  const actions =
    sources.length > 1
      ? [...packs, action, FileAction.CONVERT, FileAction.EDIT]
      : [action, FileAction.CONVERT, FileAction.EDIT, ...packs];
  return { choose: (ops) => workerLane(new Set(actions), { ...ask, ops }, engines) };
}

/** New content is written by a model. Only four things are made of the sources themselves. */
function createOffers(ask: LaneAsk, engines: Engines): LaneOffer[] {
  const { sources, format } = ask;
  // One photo made to move is a video model's work, never a still clip.
  const still = MOVING_FORMATS.has(format) && sources.length === 1;
  const worker: LaneOffer = {
    choose: (ops) =>
      still ? null : workerLane(new Set([FileAction.CREATE]), { ...ask, ops }, engines),
  };
  const lane = writeLane(format);
  const moving = still && sources.every((ref) => isFamily(ref, FileInputFamily.IMAGE));
  // One new file out of the words of all of them is what a writer makes anyway; photos are joined.
  const joins = sources.every(
    (ref) => ref.text !== undefined || READABLE_FAMILIES.has(familyOfRef(ref)),
  );
  const follows = joins ? new Set([...WRITER_OPS, FileOpType.MERGE]) : WRITER_OPS;
  return lane.lane === FileLane.NONE && !moving
    ? [worker, workerOffer(ask, engines)]
    : [worker, written(format, follows)];
}

/** The same file in the same type, with no operation named. */
function sameFormatLane(
  { action, format, rewords }: LaneAsk,
  ref: FileRef,
  worker: FileLaneChoice | null,
): FileLaneChoice {
  // "change the rent and send it as pdf and word": its own type is the edited file, not the original.
  if (action !== FileAction.EDIT && !(rewords === true && action === FileAction.CONVERT)) {
    // A table asked for in its own type is one that opens wrongly: it is written again, clean.
    const rewritten = action === FileAction.CONVERT && familyOfRef(ref) === FileInputFamily.DATA;
    return rewritten && worker !== null ? worker : { lane: FileLane.SAME };
  }
  if (OFFICE_EDIT_FORMATS.has(format)) {
    return {
      lane: FileLane.TRANSFORM,
      action: FileAction.EDIT,
      engine: FileEngineId.OFFICE_EDIT,
      needsEditPlan: true,
    };
  }
  if (TABLE_EDIT_FORMATS.has(format)) {
    return worker?.lane === FileLane.TRANSFORM
      ? { ...worker, needsEditPlan: true }
      : { lane: FileLane.NONE };
  }
  if (WRITER_EDITABLE_FORMATS.has(format)) {
    return { lane: FileLane.WRITE, kind: FileGenerationKind.DOCUMENT };
  }
  if (REWRITTEN_FORMATS.has(format)) {
    const lost = DESIGNED_FAMILIES.has(familyOfRef(ref));
    return {
      lane: FileLane.WRITE,
      kind: FileGenerationKind.NICHE,
      ...(lost ? { layoutLost: true } : {}),
    };
  }
  return format === FileFormat.ZIP
    ? { lane: FileLane.WRITE, kind: FileGenerationKind.PROJECT }
    : { lane: FileLane.NONE };
}

/** The last answer or pasted words: laid out as they are, unless something new is asked for. */
function textOffers(ask: LaneAsk, text: string, engines: Engines): LaneOffer[] {
  const { action, format, ops } = ask;
  const data = pastedDataFormat(text);
  const reworded =
    action === FileAction.CREATE ||
    ask.rewords === true ||
    (action === FileAction.EDIT && ops.length === 0);
  const offers: LaneOffer[] = [];
  if (data !== null && action !== FileAction.CREATE && PASTED_DATA_OUTPUTS.has(format)) {
    const worker = workerOffer(ask, engines);
    offers.push({
      choose: (some) => {
        const lane = worker.choose(some);
        return lane?.lane === FileLane.TRANSFORM && reworded
          ? { ...lane, needsEditPlan: true }
          : lane;
      },
    });
    if (reworded) {
      return offers;
    }
  }
  if (reworded) {
    return [written(format, WRITER_OPS)];
  }
  const kind = TEXT_RENDER_KINDS.get(format);
  if (kind !== undefined) {
    offers.push(only({ lane: FileLane.RENDER, kind }, true));
  }
  if (TABLE_FORMATS.has(format) && hasTable(text)) {
    offers.push(only({ lane: FileLane.RENDER, kind: FileGenerationKind.DOCUMENT }, true));
  }
  if (ARCHIVE_FORMATS.has(format) && ops.length === 0) {
    const packed = { lane: FileLane.WRITE as const, kind: FileGenerationKind.DOCUMENT };
    return [...offers, { ...only(packed, true), written: true }];
  }
  return [...offers, written(format, WRITER_OPS)];
}

function translateOffers(ref: FileRef, format: FileFormat): LaneOffer[] {
  const lost = DESIGNED_FAMILIES.has(familyOfRef(ref));
  // A model never types a table again, in any language: tables go through a workbook.
  const table = ref.format !== null && SHEET_FORMATS.has(ref.format) && SHEET_FORMATS.has(format);
  return [
    ...(ref.format === null ? [] : [translator(ref, ref.format, format)]),
    ...(table ? [] : [written(format, WRITER_OPS, lost)]),
  ];
}

function translator(ref: FileRef, source: FileFormat, format: FileFormat): LaneOffer {
  return {
    choose: (ops) => {
      const row = findFileCapability({
        input: familyOfRef(ref),
        source,
        action: FileAction.EDIT,
        output: format,
        ops: ops.map((op) => op.type),
        engine: FileEngineId.TRANSLATE,
      });
      return row === null ? null : { lane: FileLane.RENDER, kind: FileGenerationKind.TRANSLATION };
    },
    relays: true,
  };
}

/** No engine keeps this one's design: its text is read and laid out again. */
function storedTextOffers(ref: FileRef, format: FileFormat): LaneOffer[] {
  const family = familyOfRef(ref);
  if (ref.format !== null) {
    const row = findFileCapability({
      input: family,
      source: ref.format,
      action: FileAction.CONVERT,
      output: format,
      engine: FileEngineId.NICHE,
    });
    if (row !== null) {
      return [only({ lane: FileLane.RENDER, kind: FileGenerationKind.NICHE }, true)];
    }
  }
  const readable = READABLE_FAMILIES.has(family) || family === FileInputFamily.LINK;
  const layoutLost = DESIGNED_FAMILIES.has(family);
  // What a link holds is known only when it is opened; a stored document gives its text and no more.
  const laidOut =
    family === FileInputFamily.LINK ? LINK_TEXT_FORMATS.has(format) : LAID_OUT_FORMATS.has(format);
  if (readable && laidOut) {
    return [only({ lane: FileLane.DELIVER, layoutLost }, true)];
  }
  if (readable && MARKDOWN_NICHE_FORMATS.has(format)) {
    return [only({ lane: FileLane.DELIVER, layoutLost, asText: true }, true)];
  }
  // Subtitles of a clip, contacts out of a sheet, a table out of a photo: a model reads and writes.
  // A project is never made up out of one stored file nobody asked to turn into one.
  const writable = (readable || PERCEIVED_FAMILIES.has(family)) && !DRAWN_FORMATS.has(format);
  return writable && !ARCHIVE_FORMATS.has(format) ? [written(format, WRITER_OPS)] : [];
}

export function writeLane(format: FileFormat): FileLaneChoice {
  if (WRITTEN_AS_JSON_FORMATS.has(format)) {
    return { lane: FileLane.WRITE, kind: FileGenerationKind.DOCUMENT };
  }
  const kind = WRITER_KINDS.get(format);
  return kind === undefined ? { lane: FileLane.NONE } : { lane: FileLane.WRITE, kind };
}
