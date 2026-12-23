import {
  FileAction,
  type FileFormat,
  type FileInputFamily,
  type FileOp,
  FileOpType,
  FileOwnerService,
  FilePasswordMode,
  findFileCapability,
} from '@claw/shared-types';

import { ARCHIVE_FORMATS, READABLE_FAMILIES } from '../constants/file-lane.constants';
import {
  FIRST_OPS,
  LAST_OPS,
  LOCK_OP,
  SOURCE_PLACE_OPS,
  WHOLE_JOB_OPS,
  WORDED_FAMILIES,
} from '../constants/file-route.constants';
import { FileLane } from '../enums/file-lane.enum';
import type { Engines, MadeLane } from '../types/file-plan.types';
import type { FilePart, LaneAsk, LaneOffer, Placed, WorkerJob } from '../types/file-route.types';
import type { FileRef } from '../types/file-turn.types';
import { familyOfFormat, familyOfRef, isFamily, isProgramEdited } from './file-format.utility';

/** Gives every operation to the lane, to a job before it or to one after it. */
export function place(offer: LaneOffer, ask: LaneAsk, engines: Engines): Placed {
  const { sources, format, ops } = ask;
  const lane: FileOp[] = [];
  const before: FileOp[] = [];
  const after: FileOp[] = [];
  const blocked: FileOpType[] = [];
  const fits = (op: FileOp): boolean =>
    offer.choose([...lane, op]) !== null && (!isLock(op) || takesLock(format, engines));
  const first = (op: FileOp): boolean => canGoFirst(op, before, ask, engines);
  const last = (op: FileOp): boolean => canGoLast(op, after, ask, engines);
  for (const op of wholeJobsFirst(ops)) {
    const exact = offer.written === true && !WHOLE_JOB_OPS.has(op.type) && first(op);
    if (exact) {
      before.push(op);
    } else if (fits(op)) {
      lane.push(op);
    } else if (LAST_OPS.has(op.type) && last(op)) {
      after.push(op);
    } else if (first(op)) {
      before.push(op);
    } else if (last(op)) {
      after.push(op);
    } else if (!isMetFreshly(op, offer)) {
      blocked.push(op.type);
    }
  }
  keepLockOutside(lane, before, after);
  const choice = offer.choose(lane);
  const readsWords = sources.every((ref) => ref.text !== undefined || isReadable(ref));
  if (choice === null || (offer.written === true && before.length > 0 && !readsWords)) {
    return { blocked: blocked.length > 0 ? blocked : typesOf(ops) };
  }
  if (blocked.length > 0 || choice.lane === FileLane.NONE) {
    return { blocked };
  }
  const part: FilePart = {
    sources: [...sources],
    before: before.length === 0 ? null : { action: FileAction.EDIT, ops: before },
    choice,
    ops: lane,
    output: format,
    ...(changesWords(ask, choice) ? { edit: true } : {}),
  };
  const finish: WorkerJob | null =
    after.length === 0 ? null : { action: FileAction.EDIT, ops: after, output: format };
  return { route: { format, parts: [part], finish } };
}

/** The operation that names the engine is placed first, or a lane for the rest would shut it out. */
function wholeJobsFirst(ops: readonly FileOp[]): FileOp[] {
  const [whole, rest] = [true, false].map((wanted) =>
    ops.filter((op) => WHOLE_JOB_OPS.has(op.type) === wanted),
  );
  return [...(whole ?? []), ...(rest ?? [])];
}

/** A locked file stops the next step: a lock is put on last, and taken off first. */
function keepLockOutside(lane: FileOp[], before: FileOp[], after: FileOp[]): void {
  const lock = lane.findIndex(isLock);
  if (after.length > 0 && lock !== -1) {
    after.push(...lane.splice(lock, 1));
  }
  const unlock = lane.findIndex(isUnlock);
  if (before.length > 0 && unlock !== -1) {
    before.unshift(...lane.splice(unlock, 1));
  }
}

function canGoFirst(
  op: FileOp,
  given: readonly FileOp[],
  { sources, format }: LaneAsk,
  engines: Engines,
): boolean {
  const packed = ARCHIVE_FORMATS.has(format);
  const fits = FIRST_OPS.has(op.type) || isUnlock(op) || (packed && !WHOLE_JOB_OPS.has(op.type));
  return (
    fits &&
    !isLock(op) &&
    sources.length > 0 &&
    sources.every(
      (ref) =>
        ref.text === undefined &&
        ref.format !== null &&
        worksOn(ref.format, familyOfRef(ref), [...given, op], engines),
    )
  );
}

function canGoLast(
  op: FileOp,
  given: readonly FileOp[],
  { sources, format }: LaneAsk,
  engines: Engines,
): boolean {
  const ofSource = SOURCE_PLACE_OPS.has(op.type) && sources.some((ref) => ref.text === undefined);
  return (
    !WHOLE_JOB_OPS.has(op.type) &&
    !isUnlock(op) &&
    !ofSource &&
    worksOn(format, familyOfFormat(format), [...given, op], engines)
  );
}

/** True when the converter does these to a file and keeps its type. */
export function worksOn(
  format: FileFormat,
  input: FileInputFamily,
  ops: readonly FileOp[],
  engines: Engines,
): boolean {
  const query = { input, source: format, action: FileAction.EDIT, output: format };
  const row = findFileCapability({ ...query, ops: typesOf(ops) }, engines);
  return row?.owner === FileOwnerService.CONVERT_WORKER;
}

/** A password can also be the one that opens the source, so an engine that takes one locks nothing. */
function takesLock(format: FileFormat, engines: Engines): boolean {
  return ARCHIVE_FORMATS.has(format) || worksOn(format, familyOfFormat(format), [LOCK_OP], engines);
}

/** A file laid out anew has none of the old one's hidden data to take off. */
function isMetFreshly(op: FileOp, offer: LaneOffer): boolean {
  return offer.relays === true && op.type === FileOpType.METADATA && !op.keep;
}

/** A change asked for in words that has to be made in the source before the lane does its part. */
function changesWords(ask: LaneAsk, choice: MadeLane): boolean {
  const [ref, ...more] = ask.sources;
  const written = choice.lane === FileLane.WRITE;
  const planned = choice.lane === FileLane.TRANSFORM && choice.needsEditPlan === true;
  if (ref === undefined || more.length > 0 || ref.text !== undefined || written || planned) {
    return false;
  }
  return ask.rewords === true ? isProgramEdited(ref) : mayChangeWords(ask, ref);
}

/** "change the title and give it to me as a PDF" names no operation, only another type. */
function mayChangeWords({ action, format, ops }: LaneAsk, ref: FileRef): boolean {
  return (
    action === FileAction.EDIT &&
    ops.length === 0 &&
    ref.format !== null &&
    ref.format !== format &&
    !ARCHIVE_FORMATS.has(format) &&
    isFamily(ref, ...WORDED_FAMILIES)
  );
}

export function typesOf(ops: readonly FileOp[]): FileOpType[] {
  return ops.map((op) => op.type);
}

function isLock(op: FileOp): boolean {
  return op.type === FileOpType.PASSWORD && op.mode === FilePasswordMode.ADD;
}

function isUnlock(op: FileOp): boolean {
  return op.type === FileOpType.PASSWORD && !isLock(op);
}

export function isReadable(ref: FileRef): boolean {
  return READABLE_FAMILIES.has(familyOfRef(ref));
}
