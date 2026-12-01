import { join } from 'node:path';

import { Injectable, Logger } from '@nestjs/common';
import { HighlightErrorCode, HighlightStage } from '@claw/shared-types';

import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import type { HighlightSignalSecond } from '../../contracts/types/highlight-signal.types';
import type {
  FencedTx,
  StageContext,
  UnitOutcome,
  UnitSpec,
  WorkUnit,
} from '../../contracts/types/highlight-stage.types';
import {
  HIGHLIGHT_FIRST_PHASE,
  HIGHLIGHT_MAX_UNIT_ATTEMPTS,
} from '../../contracts/constants/highlight-engine.constants';
import {
  HIGHLIGHT_STT_AUDIO_PREFIX,
  HIGHLIGHT_STT_MAX_WAV_BYTES,
  HIGHLIGHT_STT_PIECE_CONCURRENCY,
  HIGHLIGHT_STT_PROBE_TIMEOUT_MS,
  HIGHLIGHT_STT_REQUEST_PREFIX,
  HIGHLIGHT_TRANSCRIBE_UNIT_PREFIX,
} from '../constants/highlight-analysis.constants';
import { HighlightAnalysisFilesAdapter } from '../adapters/highlight-analysis-files.adapter';
import { HighlightTranscriptionClient } from '../clients/highlight-transcription.client';
import { HighlightNeighbourSide } from '../enums/highlight-neighbour-side.enum';
import { HighlightTranscriptionOutcomeKind } from '../enums/highlight-transcription-outcome-kind.enum';
import { HighlightAnalysisRepository } from '../repositories/highlight-analysis.repository';
import {
  highlightAudioChunkSchema,
  highlightTranscribeUnitResultSchema,
} from '../schemas/highlight-analysis-unit.schema';
import { HighlightAnalysisPortsService } from '../services/highlight-analysis-ports.service';
import type {
  HighlightAudioChunk,
  HighlightHeardPiece,
  HighlightSpeechPiece,
  HighlightTranscribedPiece,
} from '../types/highlight-analysis.types';
import {
  planHighlightChunks,
  quietHighlightSeconds,
} from '../utilities/highlight-chunk-plan.utility';
import { readHighlightSignals } from '../utilities/highlight-signal-read.utility';
import { withoutHighlightClockStamps } from '../utilities/highlight-piece-clock.utility';
import { highlightWavPauses } from '../utilities/highlight-speech-pause.utility';
import {
  highlightPiecePauses,
  highlightPieceSeq,
  planHighlightPieces,
  sliceHighlightWav,
} from '../utilities/highlight-speech-piece.utility';
import { toHighlightTranscribeResult } from '../utilities/highlight-transcribe-result.utility';
import { trimHighlightOverlap } from '../utilities/highlight-transcript-stitch.utility';
import { HighlightAssetManager } from './highlight-asset.manager';

/**
 * One TRANSCRIBE chunk of at most 29 seconds, cut at the pauses SCAN measured, and sent to
 * speech-to-text in pieces of at most 12 s cut at the pauses of its own audio (ADR-247). A failed
 * chunk is a gap: text is never invented.
 */
@Injectable()
export class HighlightTranscribeManager {
  private readonly logger = new Logger(HighlightTranscribeManager.name);

  constructor(
    private readonly ports: HighlightAnalysisPortsService,
    private readonly assets: HighlightAssetManager,
    private readonly files: HighlightAnalysisFilesAdapter,
    private readonly client: HighlightTranscriptionClient,
    private readonly repository: HighlightAnalysisRepository,
  ) {}

  /** No unit for a source with no audio track. */
  async plan(ctx: StageContext): Promise<UnitSpec[]> {
    const signals = readHighlightSignals(await this.repository.listSignalData(ctx.job.id));
    if (!(await this.hasAudio(ctx.job.id, signals))) return [];
    return planHighlightChunks(ctx.job.durationMs, quietHighlightSeconds(signals)).map((chunk) => ({
      unitKey: `${HIGHLIGHT_TRANSCRIBE_UNIT_PREFIX}${String(chunk.seq)}`,
      phase: HIGHLIGHT_FIRST_PHASE,
      input: { ...chunk },
    }));
  }

  async run(ctx: StageContext, unit: WorkUnit, signal: AbortSignal): Promise<UnitOutcome> {
    const chunk = highlightAudioChunkSchema.parse(unit.input);
    const sourcePath = await this.assets.sourcePath(ctx.job.id);
    if (sourcePath === null) {
      return {
        kind: HighlightUnitOutcomeKind.FAIL,
        errorCode: HighlightErrorCode.HIGHLIGHT_ASSET_MISSING,
        rewindTo: HighlightStage.ACQUIRE,
      };
    }
    const wav = await this.extract(ctx, chunk, sourcePath, signal);
    if (wav === null) {
      return {
        kind: HighlightUnitOutcomeKind.FAIL,
        errorCode: HighlightErrorCode.HIGHLIGHT_TRANSCRIPTION_FAILED,
      };
    }
    const isLastTry = unit.attempts >= HIGHLIGHT_MAX_UNIT_ATTEMPTS;
    return this.transcribe(ctx.job.id, chunk, wav, isLastTry, signal);
  }

  /** The rows (stitched to their neighbours) and the platform's cost, in the unit's commit. */
  async persist(tx: FencedTx, jobId: string, stored: unknown): Promise<void> {
    for (const piece of highlightTranscribeUnitResultSchema.parse(stored).pieces) {
      await this.persistPiece(tx, jobId, piece);
    }
  }

  private async persistPiece(
    tx: FencedTx,
    jobId: string,
    piece: HighlightTranscribedPiece,
  ): Promise<void> {
    const { cost, ...segment } = piece;
    await this.repository.recordTranscriptionCost(tx, jobId, cost);
    const previous = await this.repository.findNeighbourSegment(
      tx,
      jobId,
      segment.startMs,
      HighlightNeighbourSide.BEFORE,
    );
    const text =
      previous !== null && previous.endMs > segment.startMs
        ? trimHighlightOverlap(previous.text, segment.text)
        : segment.text;
    if (text === '') {
      await this.repository.removeSegment(tx, jobId, segment.seq);
      return;
    }
    await this.repository.saveSegment(tx, jobId, { ...segment, text });
    await this.stitchNext(tx, jobId, segment, text);
  }

  /** Chunks run in parallel, so the next one may already be stored with the repeated words. */
  private async stitchNext(
    tx: FencedTx,
    jobId: string,
    current: HighlightAudioChunk,
    text: string,
  ): Promise<void> {
    const next = await this.repository.findNeighbourSegment(
      tx,
      jobId,
      current.startMs,
      HighlightNeighbourSide.AFTER,
    );
    if (next === null || next.startMs >= current.endMs) return;
    const trimmed = trimHighlightOverlap(text, next.text);
    if (trimmed === next.text) return;
    await (trimmed === ''
      ? this.repository.removeSegment(tx, jobId, next.seq)
      : this.repository.setSegmentText(tx, jobId, next.seq, trimmed));
  }

  /**
   * The chunk's audio as the pieces speech-to-text hears, cut at the pauses measured on that same
   * audio. Speech-to-text gives no word times: each piece edge is a second that is known. A WAV
   * that cannot be read goes whole.
   */
  private piecesOf(chunk: HighlightAudioChunk, wav: Buffer): HighlightSpeechPiece[] {
    const pauses = highlightWavPauses(wav, chunk.startMs);
    const ranges = pauses === null ? [chunk] : planHighlightPieces(chunk, pauses);
    return ranges.map((range, index) => {
      const from = range.startMs - chunk.startMs;
      const to = range.endMs - chunk.startMs;
      return {
        seq: highlightPieceSeq(chunk.seq, index),
        startMs: range.startMs,
        endMs: range.endMs,
        wav: ranges.length === 1 ? wav : (sliceHighlightWav(wav, from, to) ?? wav),
        pauses: highlightPiecePauses(pauses, range),
      };
    });
  }

  /** Measured loudness proves audio; with none measured, the file itself is asked. */
  private async hasAudio(
    jobId: string,
    signals: readonly HighlightSignalSecond[],
  ): Promise<boolean> {
    if (signals.some((second) => second.loudnessLufs !== null)) return true;
    const path = await this.assets.sourcePath(jobId);
    // A missing source is planned as usual: the first unit then rewinds to ACQUIRE.
    if (path === null) return true;
    const info = await this.ports.tool.probeFile(
      path,
      AbortSignal.timeout(HIGHLIGHT_STT_PROBE_TIMEOUT_MS),
    );
    return info.hasAudio;
  }

  private async extract(
    ctx: StageContext,
    chunk: HighlightAudioChunk,
    sourcePath: string,
    signal: AbortSignal,
  ): Promise<Buffer | null> {
    const directory = await this.ports.workspace.jobDirectory(ctx.job.id);
    const outputPath = join(directory, `${HIGHLIGHT_STT_AUDIO_PREFIX}${String(chunk.seq)}.wav`);
    try {
      await this.ports.tool.extractAudio(
        {
          sourcePath,
          outputPath,
          startMs: chunk.startMs,
          endMs: chunk.endMs,
          generation: ctx.lease.generation,
        },
        signal,
      );
      return await this.files.readBounded(outputPath, HIGHLIGHT_STT_MAX_WAV_BYTES);
    } finally {
      await this.files.remove(outputPath);
    }
  }

  /**
   * Every piece must be heard, except on the last try: then a minority that stays unheard (a
   * provider blocks the same words every time) is left as a gap and the rest is kept. Text is
   * never made up.
   */
  private async transcribe(
    jobId: string,
    chunk: HighlightAudioChunk,
    wav: Buffer,
    isLastTry: boolean,
    signal: AbortSignal,
  ): Promise<UnitOutcome> {
    const pieces = this.piecesOf(chunk, wav);
    const heard: HighlightHeardPiece[] = [];
    for (let at = 0; at < pieces.length; at += HIGHLIGHT_STT_PIECE_CONCURRENCY) {
      const batch = pieces.slice(at, at + HIGHLIGHT_STT_PIECE_CONCURRENCY);
      heard.push(...(await Promise.all(batch.map((piece) => this.hear(jobId, piece, signal)))));
      if (!isLastTry && heard.some((piece) => piece.result === null)) break;
    }
    const results = withoutHighlightClockStamps(heard.flatMap((piece) => piece.result ?? []));
    const isMostHeard = results.length > 0 && results.length * 2 >= pieces.length;
    if (results.length === pieces.length || (isLastTry && isMostHeard)) {
      if (results.length < pieces.length) {
        const missing = String(pieces.length - results.length);
        this.logger.warn(
          `pieces left as a gap jobId=${jobId} seq=${String(chunk.seq)} n=${missing}`,
        );
      }
      return { kind: HighlightUnitOutcomeKind.DONE, result: { pieces: results } };
    }
    this.logger.warn(`chunk not transcribed jobId=${jobId} seq=${String(chunk.seq)}`);
    const errorCode = HighlightErrorCode.HIGHLIGHT_TRANSCRIPTION_FAILED;
    const isRefused = heard.some(
      (piece) => piece.outcome.kind === HighlightTranscriptionOutcomeKind.REJECTED,
    );
    return isRefused
      ? { kind: HighlightUnitOutcomeKind.FAIL, errorCode }
      : { kind: HighlightUnitOutcomeKind.RETRY, errorCode };
  }

  /**
   * One piece. A passing failure is asked once more here, so one busy answer does not start the
   * whole chunk (and the pieces already paid for) again.
   */
  private async hear(
    jobId: string,
    piece: HighlightSpeechPiece,
    signal: AbortSignal,
  ): Promise<HighlightHeardPiece> {
    const started = Date.now();
    const requestId = `${HIGHLIGHT_STT_REQUEST_PREFIX}:${jobId}:${String(piece.seq)}`;
    let outcome = await this.client.transcribe(piece.wav, requestId, signal);
    if (outcome.kind === HighlightTranscriptionOutcomeKind.TRANSIENT && !signal.aborted) {
      outcome = await this.client.transcribe(piece.wav, requestId, signal);
    }
    if (outcome.kind !== HighlightTranscriptionOutcomeKind.OK) return { outcome, result: null };
    const latencyMs = Date.now() - started;
    const { reply } = outcome;
    return {
      outcome,
      result: toHighlightTranscribeResult(jobId, piece, reply, latencyMs, piece.pauses),
    };
  }
}
