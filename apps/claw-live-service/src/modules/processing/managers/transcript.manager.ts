import { randomUUID } from 'node:crypto';

import { Injectable, Logger } from '@nestjs/common';

import { LiveChunkOutcome } from '../../../common/enums/live-chunk-outcome.enum';
import { LiveStreamEventType } from '../../../common/enums/live-stream-event-type.enum';
import { resolveSpokenLanguage } from '../../../common/utilities/language.utility';
import { LiveFeedEventKind, LivePipelineStage } from '../../../generated/prisma';
import { TranscriptionAdapter } from '../adapters/transcription.adapter';
import { STT_FAILED_COST_PREFIX, SUMMARY_WINDOW_MS } from '../constants/processing.constants';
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
 * its provider cost + a CAPTION event. No speech is a silence; an STT failure after
 * retries is a GAP marker. Text is never invented. A call that was billed and gave nothing is
 * booked as its own failed cost row.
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
    memory.processedMs += chunk.endAt - chunk.startAt;
    const text = reply.text.trim();
    if (reply.noSpeech || text === '') {
      await this.commitSilence(context, chunk, reply);
      return { outcome: LiveChunkOutcome.SILENCE, line: null };
    }
    const language = resolveSpokenLanguage(reply.language, text, memory.spokenLanguage);
    if (language !== null) memory.spokenLanguage = language;
    const line = await this.commitSegment(context, chunk, { ...reply, language }, text);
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
    if (failedAttempts.length === 0) return;
    try {
      await this.runs.recordProviderCosts(
        failedAttempts.map((attempt) => ({
          idempotencyKey: `${STT_FAILED_COST_PREFIX}:${runId}:${String(chunk.startAt)}:${randomUUID()}`,
          runId,
          stage: LivePipelineStage.STT,
          provider: attempt.provider,
          model: attempt.model,
          units: Math.round(attempt.durationSeconds),
          costMicroUsd: attempt.costMicroUsd,
          succeeded: false,
        })),
      );
    } catch {
      const spent = failedAttempts.reduce((sum, attempt) => sum + attempt.costMicroUsd, 0);
      this.logger.error(
        `failed speech calls not booked runId=${runId} n=${String(failedAttempts.length)} costMicroUsd=${String(spent)}`,
      );
    }
  }

  private async commitSegment(
    context: WorkerContext,
    chunk: AudioChunk,
    reply: TranscribeReply,
    text: string,
  ): Promise<TranscriptLine> {
    const runId = context.lease.runId;
    return this.writer.commit(context.lease, async (tx) => {
      const run = await tx.liveProcessingRun.update({
        where: { id: runId },
        data: { nextSegmentSeq: { increment: 1 }, checkpointAt: BigInt(chunk.endAt) },
        select: { nextSegmentSeq: true },
      });
      const seq = run.nextSegmentSeq - 1;
      const segment = await tx.liveTranscriptSegment.create({
        data: {
          runId,
          seq,
          startAt: BigInt(chunk.startAt),
          endAt: BigInt(chunk.endAt),
          text,
          language: reply.language,
          provider: reply.provider,
        },
        select: { id: true },
      });
      await recordProviderCost(
        tx,
        this.costInput(`stt:${runId}:${String(seq)}`, runId, reply, chunk),
      );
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
    reply: TranscribeReply,
  ): Promise<void> {
    const runId = context.lease.runId;
    await this.writer.commit(context.lease, async (tx) => {
      await tx.liveProcessingRun.update({
        where: { id: runId },
        data: { checkpointAt: BigInt(chunk.endAt) },
      });
      await recordProviderCost(
        tx,
        this.costInput(`stt:${runId}:t${String(chunk.startAt)}`, runId, reply, chunk),
      );
    });
  }

  private async commitGap(context: WorkerContext, chunk: AudioChunk): Promise<void> {
    const runId = context.lease.runId;
    const eventKey = `gap:${String(chunk.startAt)}`;
    await this.writer.commit(context.lease, async (tx) => {
      await tx.liveFeedEvent.upsert({
        where: { runId_eventKey: { runId, eventKey } },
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
      // Caption latency: from the end of the speech (media wall clock) to this commit.
      latencyMs: Math.max(0, Date.now() - chunk.endAt),
      idempotencyKey,
      runId,
      stage: LivePipelineStage.STT,
      provider: reply.provider,
      model: reply.model,
      units: Math.round(reply.durationSeconds),
      costMicroUsd: reply.costMicroUsd,
      succeeded: true,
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
