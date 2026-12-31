import { Injectable, Logger, Optional } from '@nestjs/common';

import { TokenLedgerContext } from '@claw/shared-types';
import {
  LONG_INPUT_EACH_PART_WINDOW_SHARE,
  LONG_INPUT_MAX_LEVELS,
  LONG_INPUT_MIN_PART_CHARS,
  LONG_INPUT_NARRATION_EVERY,
  LONG_INPUT_NOTES_CACHE_MAX_ENTRIES,
  LONG_INPUT_NOTES_CACHE_TTL_MS,
  LONG_INPUT_PARALLEL_PARTS,
  LONG_INPUT_PART_CONTINUE_ROUNDS,
  LONG_INPUT_PART_WINDOW_SHARE,
  LONG_INPUT_READ_WORKFLOW,
  LONG_INPUT_STOPPED_PART_NOTE,
  LONG_OUTPUT_CONTINUE_NOTE,
} from '../constants/long-input.constants';
import { RuntimeRunStoppedException } from '../../../common/errors';
import { NarrationKind } from '../../../common/enums/narration-kind.enum';
import { NarrationService } from '../services/narration.service';
import type {
  LongInputReadRequest,
  LongInputResult,
  LongReadNotes,
  LongReadRequest,
  LongReadTarget,
  OversizedFile,
} from '../types/long-input.types';
import { mapWithConcurrency } from '../utilities/bounded-parallel.utility';
import { classifyModelTurn } from '../utilities/model-turn.utility';
import {
  buildEachPartPrompt,
  buildMergePrompt,
  buildModeJudgePrompt,
  buildPartPrompt,
  cancelledResponse,
  digestOf,
  eachPartSampledNote,
  formatReadingNotes,
  parseEachPartVerdict,
  planParts,
  readingContext,
  splitIntoParts,
} from '../utilities/long-input.utility';
import { LongNotesCache } from '../utilities/long-notes-cache.utility';
import { openStopScope } from '../utilities/stop-scope.utility';
import { isGenerationProvider } from '../utilities/generation-provider.utility';
import { RESEARCH_PLANNER_MIN_OUTPUT_TOKENS } from '../../../common/constants/research-gate.constants';
import { estimateTokensFromText } from '../utilities/token-estimator.utility';
import { ChatStreamService } from '../services/chat-stream.service';
import { ResearchGateService } from '../services/research-gate.service';
import { StreamCancellationService } from '../services/stream-cancellation.service';
import type { LlmResponse } from '../types/execution.types';
import { APPROX_CHARS_PER_TOKEN } from '../../../common/constants/execution.constants';
import { resolveModelTokenBudget } from '../utilities/model-token-budget.utility';
import { withPlanInputRoom } from '../utilities/plan-input-room.utility';
import { isWrittenWhole } from '../utilities/written-content.utility';
import { ChatExecutionManager } from './chat-execution.manager';

/**
 * Reads a file that does not fit the answering model's window in model-sized parts (ADR-231): each part is one
 * metered call through `callProvider` with the user's request, the notes of every part replace the file's text in
 * the answering prompt, and notes that still do not fit are merged again. A part that fails keeps its place with a
 * one-line gap note, so the answer never claims a part it did not see.
 *
 * One reader for every surface (rule 59, ADR-231 amendment 2026-11-28): normal chat reads for its answering model
 * (`readAll`), every other surface names its own model, window, ledger column and lane in a `LongReadTarget`
 * (`readFor`), so a Compare lane, a Consensus candidate, an Escalation tier and a lab stage read through the same code.
 */
@Injectable()
export class LongInputReaderManager {
  private readonly logger = new Logger(LongInputReaderManager.name);
  private readonly shared = new LongNotesCache(
    LONG_INPUT_NOTES_CACHE_TTL_MS,
    LONG_INPUT_NOTES_CACHE_MAX_ENTRIES,
  );

  constructor(
    private readonly execution: ChatExecutionManager,
    private readonly narration: NarrationService,
    private readonly gate: ResearchGateService,
    private readonly stream: ChatStreamService,
    // Optional so hand-built specs keep their shape. Absent: a Stop does not reach a reading, as before.
    @Optional() private readonly cancellation?: StreamCancellationService,
  ) {}

  /** Normal chat: the answering model reads, under the thread's Stop key. */
  async readAll(input: LongInputReadRequest): Promise<LongInputResult> {
    if ((input.context.oversizedFiles ?? []).length === 0 || isWrittenWhole(input.context)) {
      return { context: input.context, answer: null };
    }
    const { selectedProvider, selectedModel } = input.payload;
    // A generator answers with an artefact, so it never reads parts itself; its writer does.
    const generates = isGenerationProvider(selectedProvider);
    const reader = generates
      ? await this.execution.textReaderFor(selectedProvider, selectedModel, input.context.userId)
      : { provider: selectedProvider, model: selectedModel };
    if (reader === undefined) {
      return { context: input.context, answer: null };
    }
    const scope = openStopScope(this.cancellation, input.payload.threadId);
    try {
      return await this.readFor({
        context: input.context,
        request: input.request,
        // Each-part mode would make the reader's text the answer, and no file.
        allowEachPart: !generates,
        target: {
          provider: reader.provider,
          model: reader.model,
          routingMode: input.payload.routingMode,
          threadId: input.payload.threadId,
          requestKey: input.payload.messageId,
          // The routed turn's parts stay inside the plan's room, like the answer call.
          threadSettings: withPlanInputRoom(input.threadSettings, input.context.modelBudget),
          ledgerContext: TokenLedgerContext.CHAT,
          stream: { messageId: input.payload.messageId },
          stopped: scope.stopped,
        },
      });
    } finally {
      scope.close();
    }
  }

  /** Any surface: the target's model reads every oversized file of the context, for the request. */
  async readFor(read: LongReadRequest): Promise<LongInputResult> {
    const oversized = read.context.oversizedFiles ?? [];
    if (oversized.length === 0) {
      return { context: read.context, answer: null };
    }
    const { target } = read;
    if (await this.appliesToEachPart(read)) {
      return {
        context: read.context,
        answer: await this.answerEachPart(
          read,
          oversized,
          this.partChars(target, LONG_INPUT_EACH_PART_WINDOW_SHARE),
        ),
      };
    }
    const partChars = this.partChars(target, LONG_INPUT_PART_WINDOW_SHARE);
    const notesById = new Map<string, string>();
    for (const file of oversized) {
      if (this.isStopped(target)) {
        break;
      }
      notesById.set(file.fileId, await this.notesOf(read, file, partChars));
    }
    if (this.isStopped(target)) {
      return {
        context: read.context,
        answer: cancelledResponse(target.provider, target.model, Date.now()),
      };
    }
    return {
      answer: null,
      context: {
        ...read.context,
        oversizedFiles: [],
        fileContents: read.context.fileContents.map((file) => {
          const notes = notesById.get(file.id);
          return notes === undefined ? file : { ...file, extractedText: notes };
        }),
      },
    };
  }

  private isStopped(target: LongReadTarget): boolean {
    return target.stopped?.() === true;
  }

  /** One judge call through the planner chain; any failure reads the file as notes. */
  private async appliesToEachPart(read: LongReadRequest): Promise<boolean> {
    if (!read.allowEachPart) {
      return false;
    }
    if (read.target.shareNotes !== true) {
      return (await this.askJudge(read.request)) === true;
    }
    const key = `each|${read.context.userId}|${digestOf(read.request)}`;
    const verdict = await this.shared.getOrCreate(key, async () => {
      const answer = await this.askJudge(read.request);
      // No verdict is not a verdict: the next call asks again.
      if (answer === null) {
        this.shared.forget(key);
      }
      return String(answer === true);
    });
    return verdict === 'true';
  }

  /** Null when no judge answered. */
  private async askJudge(request: string): Promise<boolean | null> {
    try {
      return await this.gate.askPlanner(
        buildModeJudgePrompt(request),
        RESEARCH_PLANNER_MIN_OUTPUT_TOKENS,
        parseEachPartVerdict,
      );
    } catch {
      return null;
    }
  }

  /**
   * Each-part mode: the request is carried out on every part, the results are joined in document order and streamed
   * as they complete in order; that joined text IS the answer (no notes, no final call).
   */
  private async answerEachPart(
    read: LongReadRequest,
    files: readonly OversizedFile[],
    partChars: number,
  ): Promise<LlmResponse> {
    const { target } = read;
    const startedAt = Date.now();
    const sections: string[] = [];
    const emitted = { chars: 0 };
    for (const file of files) {
      if (this.isStopped(target)) {
        break;
      }
      sections.push(await this.eachPartOfFile(read, file, partChars, files.length > 1, emitted));
    }
    const content = sections.join('\n\n');
    this.logger.log(
      `answerEachPart: model=${target.provider}/${target.model} files=${String(files.length)} chars=${String(content.length)}`,
    );
    return {
      content,
      provider: target.provider,
      model: target.model,
      outputTokens: estimateTokensFromText(content),
      latencyMs: Date.now() - startedAt,
      usedFallback: false,
      finishReason: this.isStopped(target) ? 'cancelled' : 'stop',
    };
  }

  /** One file's part-by-part result, streamed in order as the parts complete. */
  private async eachPartOfFile(
    read: LongReadRequest,
    file: OversizedFile,
    partChars: number,
    withHeading: boolean,
    emitted: { chars: number },
  ): Promise<string> {
    const { target } = read;
    const plan = planParts(splitIntoParts(file.text, partChars), target.maxParts);
    await this.narrate(target, file.filename, plan.total, 0);
    const results = new Map<number, string>();
    let next = 0;
    let wrote = false;
    const heading = withHeading ? `## ${file.filename}\n\n` : '';
    this.emit(target, heading, emitted);
    await mapWithConcurrency(plan.picked, LONG_INPUT_PARALLEL_PARTS, async (part, slot) => {
      const result = await this.askUntilDone(
        read,
        buildEachPartPrompt(read.request, file.filename, part.index + 1, plan.total, part.text),
        `${target.requestKey}:each:${file.fileId}:${String(part.index)}`,
      );
      results.set(slot, result ?? this.gapOf(target, part.index, 'could not be processed'));
      for (let text = results.get(next); text !== undefined; text = results.get(next)) {
        if (text.length > 0) {
          this.emit(target, `${wrote ? '\n\n' : ''}${text}`, emitted);
          wrote = true;
        }
        next += 1;
      }
    });
    if (!this.isStopped(target)) {
      await this.narrate(target, file.filename, plan.total, plan.total);
    }
    const body = plan.picked
      .map((_part, slot) => results.get(slot) ?? '')
      .filter((text) => text.length > 0)
      .join('\n\n');
    const note = eachPartSampledNote(plan.picked.length, plan.total);
    if (note.length > 0) {
      this.emit(target, `\n\n${note}`, emitted);
    }
    return `${heading}${body}${note.length > 0 ? `\n\n${note}` : ''}`;
  }

  /** The line that holds a failed part's place; nothing once the user stopped (the answer is already cut). */
  private gapOf(target: LongReadTarget, index: number, reason: string): string {
    return this.isStopped(target) ? '' : `[Part ${String(index + 1)} ${reason}.]`;
  }

  private emit(target: LongReadTarget, delta: string, emitted: { chars: number }): void {
    if (delta.length === 0 || target.stream === undefined) {
      return;
    }
    emitted.chars += delta.length;
    this.stream.emitContentDelta(target.threadId, {
      provider: target.provider,
      model: target.model,
      messageId: target.stream.messageId,
      ...(target.stream.laneId === undefined ? {} : { laneId: target.stream.laneId }),
      ...(target.stream.parallelGroupId === undefined
        ? {}
        : { parallelGroupId: target.stream.parallelGroupId }),
      delta,
      accumulatedChars: emitted.chars,
    });
  }

  /** One narration line; a side-by-side surface names the model and rides the lane's frame. */
  private async narrate(
    target: LongReadTarget,
    name: string,
    parts: number,
    done: number,
  ): Promise<void> {
    if (target.threadId.length === 0) {
      return;
    }
    await this.narration.append(target.threadId, {
      kind: NarrationKind.LONG_INPUT,
      params: {
        name,
        parts,
        done,
        ...(target.lane === undefined ? {} : { model: target.lane.model }),
      },
      ...(target.lane === undefined ? {} : { lane: target.lane }),
    });
  }

  private partChars(target: LongReadTarget, share: number): number {
    const window = resolveModelTokenBudget({
      contextWindowTokens: target.threadSettings?.contextWindowTokens ?? null,
      provider: target.threadSettings?.provider ?? null,
      requestedOutputTokens: target.threadSettings?.maxTokens ?? null,
      inputCeilingTokens: target.threadSettings?.planSharedTokens,
      systemOverheadTokens: 0,
      toolOverheadTokens: 0,
    });
    return Math.max(
      LONG_INPUT_MIN_PART_CHARS,
      Math.floor(window.availableInputTokens * APPROX_CHARS_PER_TOKEN * share),
    );
  }

  /** The file's notes: read now, or, when this model already read it for this request in this run, reused. */
  private async notesOf(
    read: LongReadRequest,
    file: OversizedFile,
    partChars: number,
  ): Promise<string> {
    const { target } = read;
    if (target.shareNotes !== true) {
      return (await this.readFile(read, file, partChars)).text;
    }
    const key = [
      'notes',
      read.context.userId,
      `${target.provider}/${target.model}`,
      String(partChars),
      String(target.maxParts ?? ''),
      digestOf(read.request),
      file.fileId,
      String(file.text.length),
    ].join('|');
    return this.shared.getOrCreate(key, async () => {
      const notes = await this.readFile(read, file, partChars);
      // A part or merge that failed (refused credit, outage, Stop) must not answer a later call: it reads again.
      if (!notes.complete) {
        this.shared.forget(key);
      }
      return notes.text;
    });
  }

  private async readFile(
    read: LongReadRequest,
    file: OversizedFile,
    partChars: number,
  ): Promise<LongReadNotes> {
    const { target } = read;
    const plan = planParts(splitIntoParts(file.text, partChars), target.maxParts);
    await this.narrate(target, file.filename, plan.total, 0);
    let done = 0;
    const results = await mapWithConcurrency(
      plan.picked,
      LONG_INPUT_PARALLEL_PARTS,
      async (part) => {
        const note = await this.ask(
          read,
          buildPartPrompt(read.request, file.filename, part.index + 1, plan.total, part.text),
          `${target.requestKey}:read:${file.fileId}:${String(part.index)}`,
        );
        done += 1;
        if (done % LONG_INPUT_NARRATION_EVERY === 0 && done < plan.picked.length) {
          await this.narrate(target, file.filename, plan.total, done);
        }
        return note;
      },
    );
    const answered = results.filter((note) => note !== null).length;
    const notes = results.map(
      (note, slot) => note ?? this.notesGapOf(target, plan.picked.at(slot)?.index ?? slot),
    );
    const joined = notes.join('\n\n');
    const merged = await this.fit(read, file, joined, partChars * 2, 1);
    if (!this.isStopped(target)) {
      await this.narrate(target, file.filename, plan.total, plan.total);
    }
    this.logger.log(
      `readAll: model=${target.provider}/${target.model} file=${file.fileId} chars=${String(file.text.length)} parts=${String(plan.total)} read=${String(answered)} notesChars=${String(merged.text.length)}${this.isStopped(target) ? ' stopped=true' : ''}`,
    );
    return {
      complete: answered === plan.picked.length && merged.complete,
      text:
        merged.text === joined
          ? formatReadingNotes(file.filename, plan, notes, false, answered)
          : formatReadingNotes(file.filename, plan, [merged.text], true, answered),
    };
  }

  private notesGapOf(target: LongReadTarget, index: number): string {
    return this.isStopped(target)
      ? LONG_INPUT_STOPPED_PART_NOTE.replace('{N}', String(index + 1))
      : `[Part ${String(index + 1)} could not be read.]`;
  }

  /** Notes longer than the room for them are merged part by part, at most LONG_INPUT_MAX_LEVELS times. */
  private async fit(
    read: LongReadRequest,
    file: OversizedFile,
    notes: string,
    room: number,
    level: number,
  ): Promise<LongReadNotes> {
    if (notes.length <= room || level > LONG_INPUT_MAX_LEVELS) {
      return { text: notes, complete: true };
    }
    const chunks = splitIntoParts(notes, room);
    const replies = await mapWithConcurrency(
      chunks,
      LONG_INPUT_PARALLEL_PARTS,
      async (chunk, index) =>
        this.ask(
          read,
          buildMergePrompt(read.request, file.filename, chunk),
          `${read.target.requestKey}:merge:${file.fileId}:${String(level)}:${String(index)}`,
        ),
    );
    const merged = replies.map((reply, index) => reply ?? chunks.at(index) ?? '');
    const next = await this.fit(read, file, merged.join('\n\n'), room, level + 1);
    return { text: next.text, complete: next.complete && !replies.includes(null) };
  }

  /** A part's result, continued while the output limit cuts it (each-part mode). Null when the first call fails. */
  private async askUntilDone(
    read: LongReadRequest,
    prompt: string,
    requestId: string,
  ): Promise<string | null> {
    let reply = await this.call(read, [prompt], requestId);
    if (reply === null) {
      return null;
    }
    let text = reply.content;
    for (
      let round = 1;
      round <= LONG_INPUT_PART_CONTINUE_ROUNDS && classifyModelTurn(reply).cutOff;
      round += 1
    ) {
      reply = await this.call(
        read,
        [prompt, text, LONG_OUTPUT_CONTINUE_NOTE],
        `${requestId}:more:${String(round)}`,
      );
      if (reply === null) {
        break;
      }
      text += reply.content;
    }
    const trimmed = text.trim();
    return trimmed.length > 0 ? trimmed : null;
  }

  /** One metered call with only the instruction as context (no history, memory or files). Null on failure. */
  private async ask(
    read: LongReadRequest,
    prompt: string,
    requestId: string,
  ): Promise<string | null> {
    const reply = await this.call(read, [prompt], requestId);
    const text = reply?.content.trim() ?? '';
    return text.length > 0 ? text : null;
  }

  /** `turns` alternate user, assistant, user, … starting with the instruction. Null on failure or after a Stop. */
  private async call(
    read: LongReadRequest,
    turns: readonly string[],
    requestId: string,
  ): Promise<LlmResponse | null> {
    const { target } = read;
    const base = read.context;
    const anchor = base.threadMessages.at(-1);
    if (anchor === undefined || this.isStopped(target)) {
      return null;
    }
    const reading = readingContext(
      base,
      turns.map((content, index) => ({
        ...anchor,
        id: `${anchor.id}:read:${String(index)}`,
        role: index % 2 === 0 ? 'USER' : 'ASSISTANT',
        content,
        metadata: null,
      })),
    );
    const context =
      target.signal === undefined ? reading : { ...reading, callAbortSignal: target.signal };
    try {
      const reply = await this.execution.callProvider(
        target.provider,
        target.model,
        context,
        Date.now(),
        false,
        target.threadSettings,
        target.routingMode,
        undefined,
        target.ledgerContext,
        {
          requestId,
          threadId: target.threadId,
          workflow: LONG_INPUT_READ_WORKFLOW,
          ...(target.surface === undefined ? {} : { surface: target.surface }),
        },
      );
      await target.onReply?.(reply);
      return reply;
    } catch (error: unknown) {
      if (error instanceof RuntimeRunStoppedException && error.billed !== undefined) {
        await target.onReply?.(error.billed);
      }
      this.logger.warn(
        `ask: ${requestId} failed - ${error instanceof Error ? error.message : 'unknown'}`,
      );
      return null;
    }
  }
}
