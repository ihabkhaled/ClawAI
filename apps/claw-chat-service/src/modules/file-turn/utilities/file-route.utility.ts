import {
  FileAction,
  FileFormat,
  FileInputFamily,
  type FileOp,
  FileOpType,
  findFileCapability,
} from '@claw/shared-types';

import {
  DESIGNED_FAMILIES,
  LINK_TEXT_FORMATS,
  MARKDOWN_NICHE_FORMATS,
} from '../constants/file-lane.constants';
import { LAST_OPS, SHEET_FORMATS, WRITER_OPS } from '../constants/file-route.constants';
import { FileGenerationKind } from '../enums/file-generation-kind.enum';
import { FileLane } from '../enums/file-lane.enum';
import type { Engines, MadeLane } from '../types/file-plan.types';
import type {
  FilePart,
  FileRoute,
  LaneAsk,
  LaneOffer,
  Placed,
  RouteAnswer,
  RoutesAsk,
} from '../types/file-route.types';
import type { FileRef } from '../types/file-turn.types';
import { familyOfFormat, familyOfRef, isFamily } from './file-format.utility';
import { isRewritten, laneOffers, writeLane } from './file-lane.utility';
import { isReadable, place, typesOf, worksOn } from './file-route-place.utility';

/**
 * How the files of one type are made out of the sources. A way is taken only when every asked
 * operation has a place in it and every source is read by it: in one job when one engine can do it
 * all, else in a chain. What fits nowhere is named, so it is said and never dropped.
 */
export function routesFor(asked: RoutesAsk, engines: Engines): RouteAnswer {
  const ask = joinsPages(asked) ? { ...asked, action: FileAction.EDIT } : asked;
  const { sources, ops } = ask;
  if (ask.rewords === true && ops.some(isJoin) && isAllWords(ask)) {
    return writtenTogether(ask, engines);
  }
  const whole = routeOf(ask, engines);
  if ('route' in whole) {
    return { routes: [whole.route], left: [], blocked: [] };
  }
  if (sources.length < 2) {
    return none(whole.blocked, sources);
  }
  if (ops.some(isJoin)) {
    return joined(ask, engines);
  }
  if (ops.some((op) => op.type === FileOpType.COMPARE || op.type === FileOpType.MAIL_MERGE)) {
    return pairedFirst(ask, engines) ?? none(whole.blocked, sources);
  }
  const each = sources.map((ref) => ({ ref, made: routeOf({ ...ask, sources: [ref] }, engines) }));
  return {
    routes: each.flatMap(({ made }) => ('route' in made ? [made.route] : [])),
    left: each.flatMap(({ ref, made }) => ('route' in made ? [] : [ref])),
    blocked: [...new Set(each.flatMap(({ made }) => ('route' in made ? [] : made.blocked)))],
  };
}

/** Files of words that are changed and put into one: only a writer does both. */
function isAllWords({ sources, format }: RoutesAsk): boolean {
  return sources.length > 1 && sources.every((ref) => isRewritten(ref, format) || isDocument(ref));
}

function isDocument(ref: FileRef): boolean {
  return isFamily(ref, FileInputFamily.DOCUMENT, FileInputFamily.PRESENTATION);
}

function writtenTogether(ask: RoutesAsk, engines: Engines): RouteAnswer {
  const { sources, ops, format } = ask;
  const choice = writeLane(format);
  if (choice.lane !== FileLane.WRITE) {
    return none([FileOpType.MERGE], sources);
  }
  const lossy = sources.some((ref) => DESIGNED_FAMILIES.has(familyOfRef(ref)));
  const lane: MadeLane = lossy ? { ...choice, layoutLost: true } : choice;
  const offer: LaneOffer = {
    choose: (some) => (some.every((op) => WRITER_OPS.has(op.type)) ? lane : null),
    relays: true,
    written: true,
  };
  const others = ops.filter((op) => !isJoin(op));
  const together = { ...ask, sources: inOrder(sources, ops.filter(isJoin)), ops: others };
  const placed = place(offer, together, engines);
  return 'route' in placed
    ? { routes: [placed.route], left: [], blocked: [] }
    : none(placed.blocked);
}

/** All the sources in one go: the first lane with a place for everything, else the nearest miss. */
function routeOf(ask: LaneAsk, engines: Engines): Placed {
  const offers = laneOffers(ask, engines);
  let blocked: FileOpType[] | null = null;
  for (const offer of offers) {
    const placed = place(offer, ask, engines);
    if ('route' in placed) {
      return placed;
    }
    if (blocked === null || (placed.blocked.length > 0 && placed.blocked.length < blocked.length)) {
      ({ blocked } = placed);
    }
  }
  return throughSheet(ask, engines) ?? { blocked: blocked ?? [] };
}

/** A table is translated as a workbook, cell by cell, and written back in the asked type. */
function throughSheet(ask: LaneAsk, engines: Engines): Placed | null {
  const { sources, format, ops } = ask;
  const [ref, ...more] = sources;
  const translate = ops.filter((op) => op.type === FileOpType.TRANSLATE);
  const from = ref?.format ?? null;
  const tables = from !== null && SHEET_FORMATS.has(from) && SHEET_FORMATS.has(format);
  if (ref === undefined || more.length > 0 || !tables || translate.length === 0) {
    return null;
  }
  const isBook = from === FileFormat.XLSX;
  const [offer] = laneOffers(
    { ...ask, format: FileFormat.XLSX, sources: [{ ...ref, format: FileFormat.XLSX }] },
    engines,
  );
  const choice = offer?.choose(translate) ?? null;
  const rest = ops.filter((op) => op.type !== FileOpType.TRANSLATE);
  const back = { input: FileInputFamily.SPREADSHEET, source: FileFormat.XLSX, output: format };
  const convert = { action: FileAction.CONVERT, ops: typesOf(rest) };
  const returns = findFileCapability({ ...back, ...convert }, engines) !== null;
  if (choice === null || choice.lane === FileLane.NONE || !returns) {
    return { blocked: typesOf(ops) };
  }
  const part: FilePart = {
    sources: [ref],
    before: isBook ? null : { action: FileAction.CONVERT, ops: [], output: FileFormat.XLSX },
    choice,
    ops: translate,
    output: FileFormat.XLSX,
    ...(ask.rewords === true ? { edit: true } : {}),
  };
  const plain = format === FileFormat.XLSX && rest.length === 0;
  const finish = plain ? null : { action: FileAction.CONVERT, ops: rest, output: format };
  return { route: { format, parts: [part], finish } };
}

/** Two files compared or merged into letters, in a type that engine does not write: laid out after. */
function pairedFirst(ask: RoutesAsk, engines: Engines): RouteAnswer | null {
  const { sources, format, ops } = ask;
  const [ref] = sources;
  const { DATA, SPREADSHEET } = FileInputFamily;
  const isTable = [DATA, SPREADSHEET].includes(familyOfFormat(format));
  const middle = isTable ? FileFormat.XLSX : FileFormat.DOCX;
  // A lock on the report in between would stop the step that lays it out.
  const paired = ops.filter((op) => !LAST_OPS.has(op.type));
  const report = routeOf({ ...ask, format: middle, ops: paired }, engines);
  const [part] = 'route' in report ? report.route.parts : [];
  if (ref === undefined || part === undefined || part.choice.lane !== FileLane.TRANSFORM) {
    return null;
  }
  const between = { ...ref, name: 'report', format: middle };
  const taken = typesOf(part.ops);
  const rest = ops.filter((op) => !taken.includes(op.type));
  const laid = routeOf(
    { action: FileAction.CONVERT, sources: [between], format, ops: rest },
    engines,
  );
  const [last] = 'route' in laid ? laid.route.parts : [];
  const isWhole = part.before === null && last?.before === null;
  // The report is laid out by a program: a model would write it again.
  if (!('route' in laid) || last === undefined || !isWhole || last.choice.lane === FileLane.WRITE) {
    return null;
  }
  const before = { action: part.choice.action, ops: part.ops, output: middle };
  const parts = [{ ...last, sources: [...sources], before }];
  return { routes: [{ ...laid.route, parts }], left: [], blocked: [] };
}

/** One file out of several no single engine reads: each brought to the type, then joined there. */
function joined(ask: RoutesAsk, engines: Engines): RouteAnswer {
  const { sources, ops, format, action } = ask;
  const join = ops.filter(isJoin);
  const others = ops.filter((op) => !isJoin(op));
  const family = familyOfFormat(format);
  const last = others.filter((op) => LAST_OPS.has(op.type));
  const finishing = last.filter((op, index) =>
    worksOn(format, family, [...join, ...last.slice(0, index), op], engines),
  );
  const each = {
    // Joining is the whole change asked for: with nothing else named the words stay as they are.
    action: action === FileAction.EDIT ? FileAction.CONVERT : action,
    format,
    ops: others.filter((op) => !finishing.includes(op)),
  };
  const parts = sources.map((ref) => ({
    ref,
    made:
      ref.format === format && each.ops.length === 0
        ? readyPart(ref, format)
        : routeOf({ ...each, sources: [ref] }, engines),
  }));
  const failed = parts.filter(({ made }) => !('route' in made) || made.route.finish !== null);
  if (failed.length === 0 && worksOn(format, family, join, engines)) {
    const finish = { action: FileAction.EDIT, ops: [...join, ...finishing], output: format };
    const all = parts.flatMap(({ made }) => ('route' in made ? made.route.parts : []));
    const lanes = all.every((part) => part.choice.lane !== FileLane.WRITE);
    if (lanes) {
      return { routes: [{ format, parts: all, finish }], left: [], blocked: [] };
    }
  }
  const text = joinedText({ ...ask, sources: inOrder(sources, join), ops: others }, engines);
  const blocked = failed.flatMap(({ made }) => ('route' in made ? [] : made.blocked));
  return (
    text ??
    none(
      [FileOpType.MERGE, ...blocked],
      failed.map(({ ref }) => ref),
    )
  );
}

/** `order` counts the sources from 1; one it does not name keeps its place at the end. */
function inOrder(sources: readonly FileRef[], join: readonly FileOp[]): FileRef[] {
  const order = join.flatMap((op) => (op.type === FileOpType.MERGE ? (op.order ?? []) : []));
  const named = order.flatMap((position) => sources.at(position - 1) ?? []);
  return [...new Set([...named, ...sources])];
}

function readyPart(ref: FileRef, output: FileFormat): Placed {
  const part = { sources: [ref], before: null, choice: { lane: FileLane.SAME }, ops: [], output };
  return { route: { format: output, parts: [part as FilePart], finish: null } };
}

/** The words of every source, one after the other, laid out as one file. */
function joinedText(ask: RoutesAsk, engines: Engines): RouteAnswer | null {
  const { sources, format, ops } = ask;
  const laysOut = LINK_TEXT_FORMATS.has(format) || MARKDOWN_NICHE_FORMATS.has(format);
  const readable = sources.every((ref) => ref.text !== undefined || isReadable(ref));
  if (!laysOut || !readable) {
    return null;
  }
  const layoutLost = sources.some((ref) => DESIGNED_FAMILIES.has(familyOfRef(ref)));
  const choice: MadeLane = { lane: FileLane.DELIVER, layoutLost };
  const offer: LaneOffer = { choose: (some) => (some.length === 0 ? choice : null), relays: true };
  const placed = place(offer, { ...ask, ops }, engines);
  if (!('route' in placed)) {
    return none(placed.blocked);
  }
  const parts = placed.route.parts.map((part) => ({ ...part, joins: true as const }));
  return { routes: [{ ...placed.route, parts }], left: [], blocked: [] };
}

/** Every source and every operation has a place. */
export function worksWhole({ routes, left, blocked }: RouteAnswer): boolean {
  return routes.length > 0 && left.length === 0 && blocked.length === 0;
}

export function isTranslation({ parts }: FileRoute): boolean {
  return parts.some(
    ({ choice }) =>
      choice.lane === FileLane.RENDER && choice.kind === FileGenerationKind.TRANSLATION,
  );
}

export function isWritten({ parts }: FileRoute): boolean {
  return parts.some(({ choice }) => choice.lane === FileLane.WRITE);
}

/** The change of the words has a place in it; without one it has to be said. */
export function rewords({ parts }: FileRoute): boolean {
  return parts.every(
    ({ choice, edit }) =>
      edit === true ||
      choice.lane === FileLane.WRITE ||
      (choice.lane === FileLane.TRANSFORM && choice.needsEditPlan === true),
  );
}

/** One step and nothing around it. */
export function onlyStep({ parts, finish }: FileRoute): FilePart | null {
  const [part, ...more] = parts;
  const plain = part !== undefined && more.length === 0 && finish === null;
  return plain && part.before === null && part.edit !== true && part.joins !== true ? part : null;
}

export function sourceNames({ parts }: FileRoute): string {
  return parts.flatMap((part) => part.sources.map((ref) => ref.name)).join(', ');
}

function none(blocked: FileOpType[], left: readonly FileRef[] = []): RouteAnswer {
  return { routes: [], left: [...left], blocked: [...new Set(blocked)] };
}

/** "Merge these" with PDFs and photos: pages are put together, whatever the model calls it. */
export function joinsPages({ action, sources, format, ops }: RoutesAsk): boolean {
  return (
    action === FileAction.CREATE &&
    format === FileFormat.PDF &&
    sources.length > 1 &&
    ops.some(isJoin) &&
    sources.every((ref) => isFamily(ref, FileInputFamily.PDF, FileInputFamily.IMAGE))
  );
}

function isJoin(op: FileOp): boolean {
  return op.type === FileOpType.MERGE;
}

/** What is done to the file besides the change of its words. */
export function otherOps({ finish }: FileRoute, part: FilePart): FileOp[] {
  return [...(part.before?.ops ?? []), ...part.ops, ...(finish?.ops ?? [])];
}
