import { Injectable, Logger } from '@nestjs/common';
import {
  FileAction,
  FileEngineId,
  FileErrorCode,
  FileFormat,
  FileOpType,
  LinkFileFormat,
  LinkFileResultCode,
} from '@claw/shared-types';

import { FileRenderClient } from '../../chat-messages/clients/file-render.client';
import { LinkFileTurnManager } from '../../chat-messages/managers/link-file-turn.manager';
import { AccessControlService } from '../../chat-messages/services/access-control.service';
import { holdFile, startRender } from '../../chat-messages/utilities/file-allowance.utility';
import { linkReplyText } from '../../chat-messages/utilities/link-file-reply.utility';
import { FileLibraryClient } from '../clients/file-library.client';
import { FileTransformClient } from '../clients/file-transform.client';
import { RenderedFileClient } from '../clients/rendered-file.client';
import { MARKDOWN_NICHE_FORMATS } from '../constants/file-lane.constants';
import { TABLE_EDIT_FORMATS } from '../constants/file-route.constants';
import { OFFICE_EDIT_FORMATS } from '../constants/file-turn.constants';
import { FileGenerationKind } from '../enums/file-generation-kind.enum';
import { FileLane } from '../enums/file-lane.enum';
import type {
  EditPlan,
  FileFailure,
  FilePart,
  FileRoute,
  RouteRun,
  SlotCounter,
  StepAnswer,
  WordsAnswer,
  WorkerJob,
} from '../types/file-route.types';
import type { FileTransformResult } from '../types/file-transform.types';
import type { FileRef, FileTurn } from '../types/file-turn.types';
import { changedCells } from '../utilities/changed-cells.utility';
import { currentFileJob } from '../utilities/file-job.utility';
import { removeLeftovers } from '../utilities/file-leftover.utility';
import { renderBodyOf, workerRequest } from '../utilities/file-request.utility';
import { resultNotes, routeText } from '../utilities/file-route-reply.utility';
import { isTranslation, otherOps, sourceNames } from '../utilities/file-route.utility';
import { carried, refusedBecause, takeSlot } from '../utilities/file-step.utility';
import { limitReply, renderingReply, reply } from '../utilities/file-turn-outcome.utility';
import { fileTurnReply, fileTurnText } from '../utilities/file-turn-reply.utility';
import { FileHelperModelManager } from './file-helper-model.manager';
import { OfficeEditPlanManager } from './office-edit-plan.manager';

/**
 * Makes one file in several steps: the pages are taken first, the type is changed, and the lock, the
 * watermark or the smaller size come last. One allowance slot is taken before the first step and
 * goes with the last one; what was made on the way is removed, whatever happens.
 */
@Injectable()
export class FileChainManager {
  private readonly logger = new Logger(FileChainManager.name);

  constructor(
    private readonly transforms: FileTransformClient,
    private readonly renderer: FileRenderClient,
    private readonly linkFiles: LinkFileTurnManager,
    private readonly access: AccessControlService,
    private readonly edits: OfficeEditPlanManager,
    private readonly helper: FileHelperModelManager,
    private readonly rendered: RenderedFileClient,
    private readonly library: FileLibraryClient,
  ) {}

  /** `solo`: nothing else is made in this turn, so a file still being laid out can be the answer. */
  async run(
    turn: FileTurn,
    route: FileRoute,
    slots: SlotCounter,
    solo: boolean,
  ): Promise<StepAnswer> {
    const { userId, locale, startedAt } = turn;
    const writer = isTranslation(route) ? await this.helper.firstWriter(userId) : undefined;
    if (isTranslation(route) && writer === undefined) {
      // Said before a slot is taken: no model, no file.
      return this.failed(route.format, FileErrorCode.ENGINE_UNAVAILABLE, sourceNames(route));
    }
    const slot = { ...turn.reservation, operationIndex: takeSlot(slots) };
    const request = { userId, feature: 'FILE_TRANSFORM' as const, slot, locale };
    const held = await holdFile(this.access, this.renderer, request);
    if (held.state === 'LIMIT') {
      return { state: 'ANSWERED', outcome: reply(limitReply(held.refusal, startedAt, locale)) };
    }
    if (held.state === 'GONE') {
      const result = await this.transforms.finished(userId, slot);
      if (result !== null) {
        return { state: 'FILES', refs: [], results: [result] };
      }
      const text = fileTurnText('notFinished', locale);
      return { state: 'ANSWERED', outcome: reply(fileTurnReply(text, startedAt)) };
    }
    if (held.state === 'MADE') {
      const card = renderingReply(turn, sourceNames(route), route.format, held.generationId, []);
      return { state: 'ANSWERED', outcome: reply(card) };
    }
    const { hold } = held;
    const run: RouteRun = {
      ...{ turn, route, hold, slot, slots, writer },
      ...{ passedOn: false, made: [], notes: [] },
    };
    try {
      const answer = await this.steps(run, solo);
      return answer.state === 'FILES' ? { ...answer, notes: run.notes } : answer;
    } finally {
      await this.close(run);
    }
  }

  /** What is done to stored files before a writer reads them. The writer's own slot counts the file. */
  async before(turn: FileTurn, part: FilePart, slots: SlotCounter): Promise<StepAnswer> {
    const hold = { reservationId: null, release: async () => {}, stopLease: () => {} };
    const route = { format: part.output, parts: [part], finish: null };
    const run: RouteRun = {
      ...{ turn, route, hold, slot: { ...turn.reservation, operationIndex: 0 } },
      ...{ slots, writer: undefined },
      ...{ passedOn: true, made: [], notes: [] },
    };
    try {
      const got = await this.first(run, part.sources, part);
      if (got.state !== 'FILES') {
        return got;
      }
      run.made.push(...got.refs.flatMap((ref) => this.ownFile(run, ref)));
      const words = await this.wordsOf(run, got.refs);
      const { notes } = run;
      return words.state === 'READ'
        ? { ...got, refs: words.refs, cut: words.cut, notes }
        : words.answer;
    } finally {
      await this.close(run);
    }
  }

  private async close(run: RouteRun): Promise<void> {
    const { hold, made, passedOn, turn } = run;
    if (passedOn) {
      hold.stopLease();
    } else {
      await hold.release(currentFileJob()?.stopped() === true ? 'CANCELLED' : run.refused);
    }
    if (!(await removeLeftovers(this.library, turn.userId, made))) {
      this.logger.error(`close: user=${turn.userId} ${String(made.length)} step files may remain`);
    }
  }

  private async steps(run: RouteRun, solo: boolean): Promise<StepAnswer> {
    const { parts, finish } = run.route;
    const refs: FileRef[] = [];
    const results: FileTransformResult[] = [];
    for (const [index, part] of parts.entries()) {
      const last = finish === null && index === parts.length - 1;
      const step = await this.part(run, part, { last, solo });
      if (step.state !== 'FILES') {
        return step;
      }
      refs.push(...step.refs);
      results.push(...step.results);
      if (finish !== null) {
        run.made.push(...step.refs.flatMap((ref) => this.ownFile(run, ref)));
      }
    }
    if (finish === null) {
      return { state: 'FILES', refs, results };
    }
    const joins = finish.ops.some((op) => op.type === FileOpType.MERGE);
    return this.convert(run, joins ? [refs] : refs.map((ref) => [ref]), finish, true);
  }

  /** A file of ours, not the user's: only those may be removed. */
  private ownFile(run: RouteRun, { fileId }: FileRef): string[] {
    const given = run.route.parts.flatMap((part) => part.sources.map((ref) => ref.fileId));
    return fileId === undefined || given.includes(fileId) ? [] : [fileId];
  }

  private async part(
    run: RouteRun,
    part: FilePart,
    at: { last: boolean; solo: boolean },
  ): Promise<StepAnswer> {
    const { choice } = part;
    const edited = part.edit === true ? await this.edited(run, part) : null;
    if (edited !== null && edited.state !== 'FILES') {
      return edited;
    }
    const ready = await this.first(run, edited?.refs ?? part.sources, part);
    if (ready.state !== 'FILES') {
      return ready;
    }
    const { refs } = ready;
    if (refs !== part.sources) {
      run.made.push(...refs.flatMap((ref) => this.ownFile(run, ref)));
    }
    if (choice.lane === FileLane.TRANSFORM) {
      const { action, engine } = choice;
      const job = { action, ops: part.ops, output: part.output };
      return this.convert(run, [refs], engine === undefined ? job : { ...job, engine }, at.last);
    }
    if (choice.lane === FileLane.RENDER) {
      return this.renderEach(run, part, refs, choice.kind, at);
    }
    return choice.lane === FileLane.DELIVER
      ? this.layOut(run, part, refs, at)
      : { state: 'FILES', refs, results: [] };
  }

  /** The operations that need the source as it is, before its content goes anywhere else. */
  private async first(run: RouteRun, refs: FileRef[], { before }: FilePart): Promise<StepAnswer> {
    if (before === null) {
      return { state: 'FILES', refs, results: [] };
    }
    const { output } = before;
    if (output !== undefined) {
      return this.convert(run, [refs], { ...before, output }, false);
    }
    const made: FileRef[] = [];
    for (const ref of refs) {
      const step = await this.convert(
        run,
        [[ref]],
        { ...before, output: ref.format ?? FileFormat.TXT },
        false,
      );
      if (step.state !== 'FILES') {
        return step;
      }
      made.push(...step.refs);
    }
    return { state: 'FILES', refs: made, results: [] };
  }

  /** The change asked for in words, in the source's own type. */
  private async edited(run: RouteRun, part: FilePart): Promise<StepAnswer> {
    const { turn } = run;
    const [ref] = part.sources;
    const format = ref?.format ?? null;
    if (ref === undefined || format === null) {
      return this.badEdit(turn);
    }
    const target = run.route.finish?.output ?? part.output;
    const plan = await this.edits.plan(turn, ref, target, otherOps(run.route, part));
    if (plan?.kind === 'ONLY_CONVERT') {
      return { state: 'FILES', refs: part.sources, results: [] };
    }
    if (!OFFICE_EDIT_FORMATS.has(format) && !TABLE_EDIT_FORMATS.has(format)) {
      return { state: 'REWRITE' };
    }
    if (plan === null) {
      return this.badEdit(turn);
    }
    const job = { action: FileAction.EDIT, ops: [], output: format };
    const office = plan.kind === 'OFFICE' ? { engine: FileEngineId.OFFICE_EDIT } : {};
    run.notes.push(routeText('reworded', turn.locale), ...changedCells(plan, turn.locale));
    return this.convert(run, [[ref]], { ...job, ...office }, false, plan);
  }

  private badEdit(turn: FileTurn): StepAnswer {
    const text = fileTurnText('badEdit', turn.locale);
    return { state: 'ANSWERED', outcome: reply(fileTurnReply(text, turn.startedAt)) };
  }

  /** One job per group of files. The slot goes with the last one of the last step. */
  private async convert(
    run: RouteRun,
    groups: readonly FileRef[][],
    job: WorkerJob,
    last: boolean,
    plan?: EditPlan,
  ): Promise<StepAnswer> {
    const refs: FileRef[] = [];
    const results: FileTransformResult[] = [];
    for (const [index, group] of groups.entries()) {
      const counted = last && index === groups.length - 1;
      const holdId = counted ? run.hold.reservationId : null;
      const { operationIndex } = counted ? run.slot : { operationIndex: takeSlot(run.slots) };
      const slot = { ...run.turn.reservation, operationIndex, holdId };
      const { output, ...rest } = job;
      const request = workerRequest(
        run.turn,
        group,
        { ...rest, outputFormats: [output] },
        { reservation: slot, ...(plan === undefined ? {} : { plan }) },
      );
      const [result] = await this.transforms.run(request);
      // Refused before it was used, nobody else gives the slot back; after that, doing it twice is nothing.
      run.passedOn = run.passedOn || (counted && result?.ok === true);
      if (result?.ok !== true) {
        run.refused = refusedBecause(result);
        // Files of this step that were made are of no use without the others.
        run.made.push(...refs.flatMap((ref) => this.ownFile(run, ref)));
        const name = group.map((ref) => ref.name).join(', ');
        return result === undefined
          ? this.failed(output, FileErrorCode.CONVERSION_FAILED, name)
          : { state: 'FAILED', result, name };
      }
      run.ocr = result.info?.ocr ?? run.ocr;
      results.push(
        run.ocr === undefined ? result : { ...result, info: { ...result.info, ocr: run.ocr } },
      );
      refs.push(
        ...result.outputs.map((file): FileRef => {
          const { fileId, filename, mimeType, sizeBytes, format } = file;
          return { ...carried(group), fileId, name: filename, mimeType, sizeBytes, format };
        }),
      );
      // An input the converter had to leave out is named, or the next step would hide it.
      run.notes.push(...resultNotes(result, run.turn.locale));
    }
    return { state: 'FILES', refs, results };
  }

  private async renderEach(
    run: RouteRun,
    { ops, output }: FilePart,
    refs: readonly FileRef[],
    kind: FileGenerationKind,
    at: { last: boolean; solo: boolean },
  ): Promise<StepAnswer> {
    const { turn, hold } = run;
    const made: FileRef[] = [];
    const results: FileTransformResult[] = [];
    for (const [index, ref] of refs.entries()) {
      const body = renderBodyOf(turn, { ops, sources: [ref] }, output, kind, run.writer);
      const counted = at.last && index === refs.length - 1;
      const generationId = counted
        ? await startRender(this.renderer, body, { feature: 'FILE_TRANSFORM', hold })
        : await this.renderer.generate(body).catch(() => null);
      if (generationId === null) {
        return this.failed(output, FileErrorCode.CONVERSION_FAILED, ref.name);
      }
      run.passedOn = run.passedOn || counted;
      if (counted && at.solo && refs.length === 1) {
        const card = renderingReply(turn, ref.name, output, generationId, run.notes);
        return { state: 'ANSWERED', outcome: reply(card) };
      }
      const file = await this.rendered.wait(generationId, turn.userId);
      if (!file.ok) {
        run.made.push(...made.flatMap((done) => this.ownFile(run, done)));
        const { ok, ...why } = file;
        return { state: 'FAILED', result: { format: output, ok, ...why }, name: ref.name };
      }
      const { fileId, filename, mimeType, sizeBytes } = file;
      const stored = { fileId, filename, mimeType, sizeBytes, format: output };
      made.push({ ...carried([ref]), ...stored, name: filename });
      const read = run.ocr === undefined ? {} : { info: { ocr: run.ocr } };
      const none = { lossNotes: [], missed: [], ...read };
      results.push({ format: output, ok: true as const, outputs: [stored], ...none });
    }
    return { state: 'FILES', refs: made, results };
  }

  /** The words of the sources, set anew in the type by a program. */
  private async layOut(
    run: RouteRun,
    part: FilePart,
    refs: readonly FileRef[],
    at: { last: boolean; solo: boolean },
  ): Promise<StepAnswer> {
    const { locale } = run.turn;
    const read = await this.wordsOf(run, refs, part.output);
    if (read.state !== 'READ') {
      return read.answer;
    }
    run.notes.push(...(read.cut ? [linkReplyText('truncated', locale).trim()] : []));
    const { choice } = part;
    const lossy = choice.lane === FileLane.DELIVER && choice.layoutLost;
    run.notes.push(...(lossy ? [fileTurnText('layoutLost', locale)] : []));
    const joined = read.refs.map((ref) => ref.text ?? '').join('\n\n');
    const [first] = read.refs;
    const texts =
      part.joins === true && first !== undefined ? [{ ...first, text: joined }] : read.refs;
    const niche = MARKDOWN_NICHE_FORMATS.has(part.output);
    const kind = niche ? FileGenerationKind.NICHE : FileGenerationKind.DOCUMENT;
    return this.renderEach(run, part, texts, kind, at);
  }

  /** Each source with its text. A table keeps its cells when a table is made of it. */
  private async wordsOf(
    run: RouteRun,
    refs: readonly FileRef[],
    output?: FileFormat,
  ): Promise<WordsAnswer> {
    const isTable = output === FileFormat.XLSX || output === FileFormat.CSV;
    const read: FileRef[] = [];
    let cut = false;
    for (const ref of refs) {
      if (ref.text !== undefined) {
        read.push(ref);
        continue;
      }
      const source = { fileId: ref.fileId };
      // Its own type would come back as the file it is; a text type would be stored as a file.
      const document = ref.format === FileFormat.PDF ? LinkFileFormat.DOCX : LinkFileFormat.PDF;
      const wanted = isTable ? LinkFileFormat.XLSX : document;
      const got = await this.linkFiles.fetch(run.turn.userId, wanted, source, null);
      const words = got.code === LinkFileResultCode.RENDER_NEEDED ? got.render : undefined;
      // A type the link step hands over as it is still has its text read when it was stored.
      const text = words?.markdown ?? (await this.edits.storedText(run.turn.userId, ref));
      if (text.trim() === '') {
        const why = this.failed(output ?? FileFormat.TXT, FileErrorCode.SOURCE_CORRUPT, ref.name);
        return { state: 'NOT_READ', answer: why };
      }
      cut = cut || words?.truncated === true;
      read.push({ ...ref, text });
    }
    return { state: 'READ', refs: read, cut };
  }

  private failed(format: FileFormat, errorCode: FileErrorCode, name: string): StepAnswer {
    const result: FileFailure = { format, ok: false, errorCode };
    this.logger.warn(`failed: format=${format} code=${errorCode}`);
    return { state: 'FAILED', result, name };
  }
}
