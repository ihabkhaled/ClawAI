import { Injectable } from '@nestjs/common';
import {
  FileAction,
  FileEngineId,
  FileErrorCode,
  FileFormat,
  LinkFileFormat,
} from '@claw/shared-types';

import { MAX_FILE_CONTENT_LENGTH } from '../../chat-messages/constants/file-content.constants';
import { DELIVERED_FILE_IDS_METADATA_KEY } from '../../chat-messages/constants/link-file.constants';
import { LinkFileTurnManager } from '../../chat-messages/managers/link-file-turn.manager';
import type { LinkFileReply } from '../../chat-messages/types/link-file-turn.types';
import { linkReplyText } from '../../chat-messages/utilities/link-file-reply.utility';
import { FileTransformClient } from '../clients/file-transform.client';
import { LINK_TEXT_FORMATS } from '../constants/file-lane.constants';
import { FileLane } from '../enums/file-lane.enum';
import { FileTurnOutcomeKind } from '../enums/file-turn-outcome-kind.enum';
import type {
  FilePart,
  FileRoute,
  MadeAnswer,
  Making,
  SlotCounter,
  StepAnswer,
} from '../types/file-route.types';
import type { FileTransformRequest, FileTransformResult } from '../types/file-transform.types';
import type { FileRef, FileTurn } from '../types/file-turn.types';
import { changedCells } from '../utilities/changed-cells.utility';
import { writeLane } from '../utilities/file-lane.utility';
import { finishFor, workerRequest } from '../utilities/file-request.utility';
import { resultNotes, routeText } from '../utilities/file-route-reply.utility';
import { isTranslation, isWritten, onlyStep, sourceNames } from '../utilities/file-route.utility';
import { readyFile, withCardNotes, workerJobs } from '../utilities/file-step.utility';
import { reply, withNotes } from '../utilities/file-turn-outcome.utility';
import {
  failureText,
  fileTurnReply,
  fileTurnText,
  lockedCode,
  resultsReply,
} from '../utilities/file-turn-reply.utility';
import { copiesSource, fileWorkFor } from '../utilities/file-work.utility';
import { pastedDataFormat } from '../utilities/pasted-text.utility';
import { FileChainManager } from './file-chain.manager';
import { OfficeEditPlanManager } from './office-edit-plan.manager';

/** Makes the files a request was turned into, and says of each one that is not made why. */
@Injectable()
export class FileMakerManager {
  constructor(
    private readonly transforms: FileTransformClient,
    private readonly linkFiles: LinkFileTurnManager,
    private readonly edits: OfficeEditPlanManager,
    private readonly chains: FileChainManager,
  ) {}

  /** Asked where the reading of a request does not say whether the words of the file change. */
  changesWords(turn: FileTurn, ref: FileRef, target: FileFormat): Promise<boolean | null> {
    return this.edits.changesWords(turn, ref, target);
  }

  /**
   * Everything a program makes is made now. What a model writes or translates takes long and comes
   * one at a time: the first is made, the others are named for the next request.
   */
  async make(
    turn: FileTurn,
    routes: readonly FileRoute[],
    given: readonly string[],
  ): Promise<MadeAnswer> {
    const written = routes.filter(isWritten);
    const [translated, ...waiting] = routes.filter(isTranslation);
    const slots: SlotCounter = { next: 0 };
    const now = routes.filter((route) => !isWritten(route) && !waiting.includes(route));
    const [only, ...more] = now;
    if (only === undefined) {
      return this.write(turn, written, given, slots);
    }
    const later = translated === undefined ? written : [...waiting, ...written];
    const notes = [...given, ...this.laterNotes(turn, now, later)];
    const step = more.length === 0 ? onlyStep(only) : null;
    const single = step === null ? null : await this.single(turn, step, notes);
    return single === null ? this.several(turn, now, notes, slots) : { outcome: reply(single) };
  }

  /** Named by type when the source is the same one, else by the file nobody has touched yet. */
  private laterNotes(
    { locale }: FileTurn,
    now: readonly FileRoute[],
    later: readonly FileRoute[],
  ): string[] {
    const done = new Set(now.map(sourceNames));
    const formats = later.filter((route) => done.has(sourceNames(route)));
    const files = later.filter((route) => !done.has(sourceNames(route)));
    const format = [...new Set(formats.map((route) => route.format.toUpperCase()))].join(', ');
    const name = [...new Set(files.map(sourceNames))].join(', ');
    return [
      ...(format === '' ? [] : [fileTurnText('nextFormat', locale, { format })]),
      ...(name === '' ? [] : [routeText('nextFile', locale, { name })]),
    ];
  }

  /** The one file of the turn, by a step that answers for itself. Null: it goes with the others. */
  private async single(
    turn: FileTurn,
    { choice, sources, output }: FilePart,
    notes: readonly string[],
  ): Promise<LinkFileReply | null> {
    const [first] = sources;
    if (first?.fileId === undefined || sources.length > 1) {
      return null;
    }
    if (choice.lane === FileLane.SAME) {
      const text = fileTurnText('done', turn.locale, { name: first.name });
      return fileTurnReply([text, ...notes].join(' '), turn.startedAt, {
        [DELIVERED_FILE_IDS_METADATA_KEY]: [first.fileId],
      });
    }
    return choice.lane === FileLane.DELIVER && choice.asText !== true
      ? this.layOut(turn, first.fileId, output, [
          ...notes,
          ...(choice.layoutLost ? [this.lost(turn)] : []),
        ])
      : null;
  }

  private lost = ({ intent, locale }: FileTurn): string =>
    intent.changesWords === true
      ? routeText('rewritten', locale)
      : fileTurnText('layoutLost', locale);

  private async layOut(
    turn: FileTurn,
    fileId: string,
    format: FileFormat,
    notes: readonly string[],
  ): Promise<LinkFileReply> {
    const { userId, locale, startedAt, request: prompt } = turn;
    const slot = { ...turn.reservation, operationIndex: 0 };
    const made = await this.linkFiles.deliver(
      {
        ...{ userId, prompt, locale, startedAt, slot, fromEarlier: false },
        format: LINK_TEXT_FORMATS.get(format) ?? LinkFileFormat.TXT,
      },
      { fileId },
    );
    const hasFile =
      made.response.fileGenerationId !== undefined ||
      Object.hasOwn(made.metadata, DELIVERED_FILE_IDS_METADATA_KEY);
    return hasFile ? withNotes(made, notes) : made;
  }

  private async several(
    turn: FileTurn,
    routes: readonly FileRoute[],
    given: readonly string[],
    slots: SlotCounter,
  ): Promise<MadeAnswer> {
    const { locale, startedAt } = turn;
    const jobs = workerJobs(routes);
    const inJobs = jobs.flat();
    const making: Making = { results: [], notes: [...given], toWrite: [], badEdit: false };
    for (const group of jobs) {
      await this.addJob(turn, group, slots, making);
    }
    making.results.push(...routes.flatMap((route) => readyFile(route) ?? []));
    const others = routes.filter((one) => !inJobs.includes(one) && readyFile(one) === null);
    for (const route of others) {
      const step = await this.chains.run(turn, route, slots, routes.length === 1);
      this.addStep(turn, route, step, routes.length === 1, making);
    }
    const { results, notes, toWrite, answered, badEdit } = making;
    if (results.length === 0 && toWrite.length > 0) {
      return this.rewritten(turn, toWrite, notes, slots);
    }
    if (results.length === 0 && answered !== undefined) {
      return { outcome: withCardNotes(answered, given) };
    }
    notes.push(
      ...toWrite.map((route) => routeText('nextFile', locale, { name: sourceNames(route) })),
    );
    const locked = lockedCode(results);
    if (locked !== null && turn.intent.action !== FileAction.CREATE) {
      return { locked };
    }
    if (badEdit && results.length === 0) {
      return { outcome: reply(fileTurnReply(fileTurnText('badEdit', locale), startedAt)) };
    }
    return { outcome: reply(resultsReply(results, [...new Set(notes)], locale, startedAt)) };
  }

  private async addJob(
    turn: FileTurn,
    group: readonly FileRoute[],
    slots: SlotCounter,
    making: Making,
  ): Promise<void> {
    const made = await this.convert(turn, group, slots, making);
    if (made === null) {
      making.notes.push(this.missed(turn, group.map(sourceNames).join(', ')));
      making.badEdit = true;
      return;
    }
    making.results.push(...made);
    making.notes.push(...made.flatMap((result) => resultNotes(result, turn.locale)));
  }

  /** `alone`: the failure is the whole answer, so nothing has to name the file again. */
  private addStep(
    turn: FileTurn,
    route: FileRoute,
    step: StepAnswer,
    alone: boolean,
    making: Making,
  ): void {
    if (step.state === 'REWRITE') {
      making.toWrite.push(route);
    } else if (step.state === 'ANSWERED') {
      making.answered ??= step.outcome;
      making.notes.push(this.missed(turn, sourceNames(route)));
    } else if (step.state === 'FAILED') {
      making.results.push(step.result);
      making.notes.push(...(alone ? [] : [this.missed(turn, step.name)]));
    } else {
      making.results.push(...step.results);
      making.notes.push(...(step.notes ?? []));
    }
  }

  private missed = (turn: FileTurn, name: string): string =>
    routeText('missed', turn.locale, { name });

  /** One call for one engine asked for several types. Null when the change could not be planned. */
  private async convert(
    turn: FileTurn,
    group: readonly FileRoute[],
    slots: SlotCounter,
    making: Making,
  ): Promise<FileTransformResult[] | null> {
    const [part] = group.flatMap((route) => route.parts);
    const [first] = part?.sources ?? [];
    if (part === undefined || first === undefined || part.choice.lane !== FileLane.TRANSFORM) {
      return null;
    }
    const { choice, ops, output } = part;
    const planned = choice.needsEditPlan === true;
    const plan = planned ? await this.edits.plan(turn, first, output) : null;
    const from = first.text === undefined ? first.format : pastedDataFormat(first.text);
    const same = from === output;
    if (planned && (plan === null || (plan.kind === 'ONLY_CONVERT' && same))) {
      return null;
    }
    const { action, engine } = choice;
    const request = workerRequest(
      turn,
      part.sources,
      {
        ...{ action, ops, outputFormats: group.map(({ format }) => format) },
        ...(engine === undefined ? {} : { engine }),
      },
      { reservation: { ...turn.reservation, operationIndex: slots.next }, plan },
    );
    const results = await this.runWithScan(request, slots);
    if (results.some((result) => result.ok)) {
      making.notes.push(...changedCells(plan, turn.locale));
    }
    return results;
  }

  /**
   * A PDF with no text in it is a scan: its words are then read off the pages. Every format asked
   * for takes a slot number, in the second try too, so no later job of the turn shares one.
   */
  private async runWithScan(
    request: FileTransformRequest,
    slots: SlotCounter,
  ): Promise<FileTransformResult[]> {
    const count = request.outputFormats.length;
    slots.next += count;
    const results = await this.transforms.run(request);
    const scanned =
      results.length > 0 &&
      results.every((result) => !result.ok && result.errorParams?.['reason'] === 'no_text_layer');
    if (!scanned) {
      return results;
    }
    const reservation = { ...request.reservation, operationIndex: slots.next };
    slots.next += count;
    const { OCR: engine } = FileEngineId;
    return this.transforms.run({ ...request, action: FileAction.CONVERT, engine, reservation });
  }

  /** The order for the writer. The other files a writer would have to make are named. */
  private async write(
    turn: FileTurn,
    routes: readonly FileRoute[],
    given: readonly string[],
    slots: SlotCounter,
  ): Promise<MadeAnswer> {
    const [route, ...later] = routes;
    const [part] = route?.parts ?? [];
    if (route === undefined || part === undefined || part.choice.lane !== FileLane.WRITE) {
      return this.notWritten(turn, FileErrorCode.CONVERSION_FAILED);
    }
    const read = part.before === null ? null : await this.chains.before(turn, part, slots);
    if (read !== null && read.state !== 'FILES') {
      return this.unread(turn, read);
    }
    // A cut-out part is given as text: its own file is gone by the time the writer starts.
    const sources: FileRef[] =
      read === null ? part.sources : read.refs.map(({ fileId: _, ...ref }) => ref);
    const copies = copiesSource(turn, part);
    const cut = read?.cut === true ? sources[0] : await this.tooLong(turn, part, copies);
    // A new version of a file has to have all of it; something new is told what it was made from.
    if (cut !== undefined && copies) {
      const text = routeText('sourceCut', turn.locale, { name: cut.name });
      return { outcome: reply(fileTurnReply(text, turn.startedAt)) };
    }
    const notes = [
      ...given,
      ...this.notesOf(read),
      ...this.laterNotes(turn, [route], later),
      ...this.lossNotes(turn, part.choice.layoutLost === true, cut !== undefined),
    ];
    const finish = finishFor(turn, route);
    const work = fileWorkFor(
      turn,
      { ops: part.ops, sources },
      {
        ...{ format: part.output, kind: part.choice.kind, operationIndex: slots.next, notes },
        ...(finish === undefined ? {} : { finish }),
      },
    );
    const fileIds = sources.flatMap((ref) => (ref.fileId === undefined ? [] : [ref.fileId]));
    return { outcome: { kind: FileTurnOutcomeKind.WORK, work, fileIds } };
  }

  private lossNotes(turn: FileTurn, layoutLost: boolean, isCut: boolean): string[] {
    return [
      ...(layoutLost ? [this.lost(turn)] : []),
      ...(isCut ? [linkReplyText('truncated', turn.locale).trim()] : []),
    ];
  }

  /** What came up while the sources were made ready for the writer. */
  private notesOf(read: StepAnswer | null): readonly string[] {
    return read?.state === 'FILES' ? (read.notes ?? []) : [];
  }

  /** A source that cannot be opened is asked for its password; any other failure is said. */
  private unread(turn: FileTurn, read: StepAnswer): MadeAnswer {
    if (read.state !== 'FAILED') {
      return this.notWritten(turn, FileErrorCode.CONVERSION_FAILED);
    }
    const { errorCode } = read.result;
    return lockedCode([read.result]) === null
      ? this.notWritten(turn, errorCode)
      : { locked: errorCode };
  }

  /** A source longer than what a model is given of a file cannot come back complete in a copy. */
  private async tooLong(
    turn: FileTurn,
    { sources }: FilePart,
    copies: boolean,
  ): Promise<FileRef | undefined> {
    for (const ref of copies ? sources : []) {
      const text = ref.text ?? (await this.edits.storedText(turn.userId, ref));
      if (text.length > MAX_FILE_CONTENT_LENGTH) {
        return ref;
      }
    }
    return undefined;
  }

  /** The words themselves are to change, in files only a writer can put them back into. */
  private rewritten(
    turn: FileTurn,
    routes: readonly FileRoute[],
    notes: readonly string[],
    slots: SlotCounter,
  ): Promise<MadeAnswer> {
    const written = routes.flatMap((route): FileRoute[] => {
      const lane = writeLane(route.format);
      if (lane.lane !== FileLane.WRITE) {
        return [];
      }
      const choice = { ...lane, layoutLost: true as const };
      return [{ ...route, parts: route.parts.map((part) => ({ ...part, choice })) }];
    });
    if (written.length === 0) {
      const text = fileTurnText('badEdit', turn.locale);
      return Promise.resolve({ outcome: reply(fileTurnReply(text, turn.startedAt)) });
    }
    return this.write(turn, written, notes, slots);
  }

  private notWritten({ locale, startedAt }: FileTurn, code: string): MadeAnswer {
    return { outcome: reply(fileTurnReply(failureText(code, locale), startedAt)) };
  }
}
