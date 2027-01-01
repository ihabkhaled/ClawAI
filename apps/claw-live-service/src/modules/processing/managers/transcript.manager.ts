import { requireRow } from '@claw/shared-utilities';
import { randomUUID } from 'node:crypto';

import { Injectable, Logger } from '@nestjs/common';

import { LiveChunkOutcome } from '../../../common/enums/live-chunk-outcome.enum';
import { LiveStreamEventType } from '../../../common/enums/live-stream-event-type.enum';
import { resolveSpokenLanguage } from '../../../common/utilities/language.utility';
import { LiveFeedEventKind, LivePipelineStage } from '../../../generated/prisma';
import { TranscriptionAdapter } from '../adapters/transcription.adapter';
import {
  STT_COST_PREFIX,
  STT_FAILED_COST_PREFIX,
  SUMMARY_WINDOW_MS,
} from '../constants/processing.constants';
import { ProcessingRunRepository } from '../repositories/processing-run.repository';
import { FencedRunWriter } from '../services/fenced-run-writer.service';
import { RunEventEmitter } from '../services/run-event-emitter.service';
import type {
  AudioChunk,
  ChunkResult,
  ProviderCostInput,
  RunMemory,
  TranscribeFailedAttempt,
  TranscribeReply,
  TranscriptLine,
  WorkerContext,
} from '../types/processing.types';
import { recordProviderCost } from '../utilities/provider-cost.utility';

/**
 * One 6 s chunk → STT → a fenced LiveTranscriptSegment (seq from the run's counter) +
 * a CAPTION event. No speech is a silence; an STT failure after retries is a GAP marker. Text is
 * never invented. Every cost is booked when the reply arrives, outside the fence: a worker that
 * loses its lease before it commits was billed all the same. A call that was billed, or may have
 * been, and gave nothing is its own failed cost row.
 */
@Injectable()
export class TranscriptManager {
  private readonly logger = new Logger(TranscriptManager.name);

  constructor(
    private readonly stt: TranscriptionAdapter,
    private readonly writer: FencedRunWriter,
    private readonly events: RunEventEmitter,
    private readonly runs: ProcessingRunRepository,
  ) {}

  async handleChunk(
    context: WorkerContext,
    memory: RunMemory,
    chunk: AudioChunk,
  ): Promise<ChunkResult> {
    const runId = context.lease.runId;
    const { reply, failedAttempts } = await this.stt.transcribe(
      chunk.wav,
      `live:${runId}:${String(chunk.startAt)}`,
    );
    await this.recordFailedCosts(runId, chunk, failedAttempts);
    memory.lastMediaAt = chunk.endAt;
    if (!reply) {
      await this.commitGap(context, chunk);
      return { outcome: LiveChunkOutcome.GAP, line: null };
    }
    // Booked before anything that can fail or be fenced. The key names this reply, not the chunk:
    // two workers that both heard it paid twice. The commit writes the same key again, in case.
    const cost = this.costInput(
      `${STT_COST_PREFIX}:${runId}:c${String(chunk.startAt)}:${randomUUID()}`,
      runId,
      reply,
      chunk,
    );
    await this.book(runId, [cost]);
    memory.processedMs += chunk.endAt - chunk.startAt;
    const text = reply.text.trim();
    if (reply.noSpeech || text === '') {
      await this.commitSilence(context, chunk, cost);
      return { outcome: LiveChunkOutcome.SILENCE, line: null };
    }
    const language = resolveSpokenLanguage(reply.language, text, memory.spokenLanguage);
    if (language !== null) memory.spokenLanguage = language;
    const line = await this.commitSegment(context, chunk, { ...reply, language }, text, cost);
    this.remember(memory, line);
    await this.events.emit([
      {
        type: LiveStreamEventType.CAPTION,
        runId,
        startAt: line.startAt,
        endAt: line.endAt,
        data: {
          segmentId: line.id,
          seq: line.seq,
          text: line.text,
          language: line.language,
          uncertain: false,
        },
      },
    ]);
    return { outcome: LiveChunkOutcome.TEXT, line };
  }

  /** Booked as soon as they are known. A write that fails never loses the caption. */
  private async recordFailedCosts(
    runId: string,
    chunk: AudioChunk,
    failedAttempts: readonly TranscribeFailedAttempt[],
  ): Promise<void> {
    await this.book(
      runId,
      failedAttempts.map((attempt) => ({
        idempotencyKey: `${STT_FAILED_COST_PREFIX}:${runId}:${String(chunk.startAt)}:${randomUUID()}`,
        runId,
        stage: LivePipelineStage.STT,
        provider: attempt.provider,
        model: attempt.model,
        units: Math.round(attempt.durationSeconds),
        costMicroUsd: attempt.costMicroUsd,
        succeeded: false,
        estimated: attempt.estimated ?? false,
      })),
    );
  }

  private async book(runId: string, costs: readonly ProviderCostInput[]): Promise<void> {
    if (costs.length === 0) return;
    try {
      await this.runs.recordProviderCosts(costs);
    } catch {
      const spent = costs.reduce((sum, cost) => sum + (cost.costMicroUsd ?? 0), 0);
      this.logger.error(
        `speech calls not booked runId=${runId} n=${String(costs.length)} costMicroUsd=${String(spent)}`,
      );
    }
  }

  private async commitSegment(
    context: WorkerContext,
    chunk: AudioChunk,
    reply: TranscribeReply,
    text: string,
    cost: ProviderCostInput,
  ): Promise<TranscriptLine> {
    const runId = context.lease.runId;
    return this.writer.commit(context.lease, async (tx) => {
      const run = requireRow(
        await tx.orm.public.LiveProcessingRun.where({ id: runId })
          .select('nextSegmentSeq')
          .updateFirst((current, { fns }) => ({
            nextSegmentSeq: fns.add(current.nextSegmentSeq, 1),
            checkpointAt: BigInt(chunk.endAt),
          })),
        'LiveProcessingRun',
      );
      const seq = run.nextSegmentSeq - 1;
      const segment = await tx.orm.public.LiveTranscriptSegment.select('id').create({
        runId,
        seq,
        startAt: BigInt(chunk.startAt),
        endAt: BigInt(chunk.endAt),
        text,
        language: reply.language,
        provider: reply.provider,
      });
      await recordProviderCost(tx, cost);
      return {
        id: segment.id,
        seq,
        startAt: chunk.startAt,
        endAt: chunk.endAt,
        text,
        language: reply.language,
      };
    });
  }

  private async commitSilence(
    context: WorkerContext,
    chunk: AudioChunk,
    cost: ProviderCostInput,
  ): Promise<void> {
    const runId = context.lease.runId;
    await this.writer.commit(context.lease, async (tx) => {
      requireRow(
        await tx.orm.public.LiveProcessingRun.where({ id: runId }).updateFirst({
          checkpointAt: BigInt(chunk.endAt),
        }),
        'LiveProcessingRun',
      );
      await recordProviderCost(tx, cost);
    });
  }

  private async commitGap(context: WorkerContext, chunk: AudioChunk): Promise<void> {
    const runId = context.lease.runId;
    const eventKey = `gap:${String(chunk.startAt)}`;
    await this.writer.commit(context.lease, async (tx) => {
      await tx.orm.public.LiveFeedEvent.upsert({
        create: {
          runId,
          eventKey,
          kind: LiveFeedEventKind.GAP,
          startAt: BigInt(chunk.startAt),
          endAt: BigInt(chunk.endAt),
          title: '',
          body: '',
          isOpen: false,
        },
        update: {},
        conflictOn: ['runId', 'eventKey'],
      });
    });
  }

  private costInput(
    idempotencyKey: string,
    runId: string,
    reply: TranscribeReply,
    chunk: AudioChunk,
  ): ProviderCostInput {
    return {
      // Caption latency: from the end of the speech (media wall clock) to the speech reply.
      latencyMs: Math.max(0, Date.now() - chunk.endAt),
      idempotencyKey,
      runId,
      stage: LivePipelineStage.STT,
      provider: reply.provider,
      model: reply.model,
      units: Math.round(reply.durationSeconds),
      costMicroUsd: reply.costMicroUsd,
      succeeded: true,
      estimated: false,
    };
  }

  private remember(memory: RunMemory, line: TranscriptLine): void {
    memory.recent.push(line);
    memory.recent = memory.recent.filter((kept) => kept.endAt >= line.endAt - SUMMARY_WINDOW_MS);
    memory.pendingTranscriptMs += line.endAt - line.startAt;
    memory.pendingFirst ??= line;
    memory.lastSpeechEndAt = line.endAt;
  }
}
