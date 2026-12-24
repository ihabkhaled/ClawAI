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
import type { TranscribeWord } from '../../../processing/types/processing.types';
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
  HighlightSpeechCostRow,
  HighlightSpeechPiece,
  HighlightTranscribedPiece,
  HighlightTranscriptionOutcome,
} from '../types/highlight-analysis.types';
import {
  planHighlightChunks,
  quietHighlightSeconds,
} from '../utilities/highlight-chunk-plan.utility';
import { readHighlightSignals } from '../utilities/highlight-signal-read.utility';
import { withoutHighlightClockStamps } from '../utilities/highlight-piece-clock.utility';
import { withProviderWordStops } from '../utilities/highlight-provider-word-stops.utility';
import { isHighlightWordTimingOn } from '../utilities/highlight-word-timing.utility';
import { highlightWavPauses } from '../utilities/highlight-speech-pause.utility';
import {
  highlightPiecePauses,
  highlightPieceSeq,
  planHighlightPieces,
  sliceHighlightWav,
} from '../utilities/highlight-speech-piece.utility';
import {
  toHighlightFailedCostRows,
  toHighlightOutcomeCostRows,
  toHighlightTranscribeResult,
} from '../utilities/highlight-transcribe-result.utility';
import { trimHighlightOverlap } from '../utilities/highlight-transcript-stitch.utility';
import { HighlightAssetManager } from './highlight-asset.manager';
import { HighlightWordTimingManager } from './highlight-word-timing.manager';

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
    private readonly wordTiming: HighlightWordTimingManager,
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
    const outcome = await this.transcribe(ctx.job.id, chunk, wav, isLastTry, signal, {
      useVendorWordTimes: isHighlightWordTimingOn(ctx.policy),
      minWordMatchPercent: ctx.policy.providerWordMinMatchPercent,
    });
    // Exact times for the inner full stops, from the same pieces' audio. Never changes the text.
    return this.wordTiming.timed(
      ctx.policy,
      ctx.job.id,
      this.piecesOf(chunk, wav),
      outcome,
      signal,
    );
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
   * Every piece must be heard, except when another try cannot help: on the last try, or when every
   * unheard piece is permanently blocked (a provider blocks the same words every time). Then a
   * minority that stays unheard is left as a gap and the rest is kept. Text is never made up.
   */
  private async transcribe(
    jobId: string,
    chunk: HighlightAudioChunk,
    wav: Buffer,
    isLastTry: boolean,
    signal: AbortSignal,
    options: { useVendorWordTimes: boolean; minWordMatchPercent: number | undefined },
  ): Promise<UnitOutcome> {
    const pieces = this.piecesOf(chunk, wav);
    const blocked = await this.repository.listBlockedPieceSeqs(jobId);
    const heard: HighlightHeardPiece[] = [];
    for (let at = 0; at < pieces.length; at += HIGHLIGHT_STT_PIECE_CONCURRENCY) {
      const batch = pieces.slice(at, at + HIGHLIGHT_STT_PIECE_CONCURRENCY);
      const answers = batch.map((piece) => this.hear(jobId, piece, blocked, signal));
      heard.push(...(await Promise.all(answers)));
      if (!isLastTry && heard.some((piece) => !this.isSettled(piece))) break;
    }
    const results = this.withVendorWordStops(
      jobId,
      withoutHighlightClockStamps(heard.flatMap((piece) => piece.result ?? [])),
      options.useVendorWordTimes ? this.vendorWordsOf(heard) : new Map(),
      options.minWordMatchPercent,
    );
    const isMostHeard = results.length > 0 && results.length * 2 >= pieces.length;
    const isNothingToRetry =
      heard.length === pieces.length && heard.every((piece) => this.isSettled(piece));
    if (results.length === pieces.length || ((isLastTry || isNothingToRetry) && isMostHeard)) {
      if (results.length < pieces.length) {
        const missing = String(pieces.length - results.length);
        this.logger.warn(
          `pieces left as a gap jobId=${jobId} seq=${String(chunk.seq)} n=${missing}`,
        );
      }
      return { kind: HighlightUnitOutcomeKind.DONE, result: { pieces: results } };
    }
    this.logger.warn(`chunk not transcribed jobId=${jobId} seq=${String(chunk.seq)}`);
    if (heard.some((p) => p.outcome.kind === HighlightTranscriptionOutcomeKind.PROVIDER_REFUSED)) {
      // The other chunks would be refused too. Nothing is charged: the analysis never starts.
      return {
        kind: HighlightUnitOutcomeKind.FAIL,
        errorCode: HighlightErrorCode.HIGHLIGHT_MODEL_UNAVAILABLE,
        endsStage: true,
      };
    }
    const errorCode = HighlightErrorCode.HIGHLIGHT_TRANSCRIPTION_FAILED;
    const isRefused = heard.some(
      (piece) => piece.outcome.kind === HighlightTranscriptionOutcomeKind.REJECTED,
    );
    return isRefused || isNothingToRetry
      ? { kind: HighlightUnitOutcomeKind.FAIL, errorCode }
      : { kind: HighlightUnitOutcomeKind.RETRY, errorCode };
  }

  /** The word times each heard piece came back with, when its vendor gives them. */
  private vendorWordsOf(heard: readonly HighlightHeardPiece[]): Map<number, TranscribeWord[]> {
    const words = new Map<number, TranscribeWord[]>();
    for (const piece of heard) {
      const { outcome, result } = piece;
      if (outcome.kind === HighlightTranscriptionOutcomeKind.OK && result !== null) {
        const given = outcome.reply.words;
        if (given !== undefined && given.length > 0) words.set(result.seq, given);
      }
    }
    return words;
  }

  /**
   * The full stops of each piece, timed by the vendor's own word times. A piece they do not fit, or
   * a vendor that gave none, is left for the aligner and the cutter's estimate: nothing here can
   * fail a unit. Counts only in the log, never a word.
   */
  private withVendorWordStops(
    jobId: string,
    pieces: HighlightTranscribedPiece[],
    wordsBySeq: ReadonlyMap<number, readonly TranscribeWord[]>,
    minMatchPercent: number | undefined,
  ): HighlightTranscribedPiece[] {
    if (wordsBySeq.size === 0) return pieces;
    const timed = withProviderWordStops(pieces, wordsBySeq, minMatchPercent);
    const stops = timed.reduce((sum, piece) => sum + (piece.wordStops?.length ?? 0), 0);
    this.logger.log(
      `vendor word times jobId=${jobId} seq=${String(pieces.at(0)?.seq ?? -1)} withTimes=${String(wordsBySeq.size)}/${String(pieces.length)} stops=${String(stops)}`,
    );
    return timed;
  }

  /** Heard, or blocked for good: asking again would change nothing. */
  private isSettled(piece: HighlightHeardPiece): boolean {
    return (
      piece.result !== null || piece.outcome.kind === HighlightTranscriptionOutcomeKind.BLOCKED
    );
  }

  /**
   * One piece. A passing failure is asked once more here, so one busy answer does not start the
   * whole chunk (and the pieces already paid for) again. A piece already blocked is not sent.
   */
  private async hear(
    jobId: string,
    piece: HighlightSpeechPiece,
    blocked: ReadonlySet<number>,
    signal: AbortSignal,
  ): Promise<HighlightHeardPiece> {
    if (blocked.has(piece.seq)) {
      return { outcome: { kind: HighlightTranscriptionOutcomeKind.BLOCKED }, result: null };
    }
    const started = Date.now();
    let outcome = await this.ask(jobId, piece, signal);
    if (outcome.kind === HighlightTranscriptionOutcomeKind.TRANSIENT && !signal.aborted) {
      outcome = await this.ask(jobId, piece, signal);
    }
    if (outcome.kind !== HighlightTranscriptionOutcomeKind.OK) return { outcome, result: null };
    const latencyMs = Date.now() - started;
    const { reply } = outcome;
    const result = toHighlightTranscribeResult(jobId, piece, reply, latencyMs, piece.pauses);
    await this.book(jobId, [{ ...result.cost, succeeded: true }]);
    return { outcome, result };
  }

  /** One call, with whatever it was billed for beyond a transcript booked as it arrives. */
  private async ask(
    jobId: string,
    piece: HighlightSpeechPiece,
    signal: AbortSignal,
  ): Promise<HighlightTranscriptionOutcome> {
    const started = Date.now();
    const requestId = `${HIGHLIGHT_STT_REQUEST_PREFIX}:${jobId}:${String(piece.seq)}`;
    const outcome = await this.client.transcribe(piece.wav, requestId, signal, (late) => {
      // The unit stopped waiting, but the call was sent and is paid for.
      void this.book(
        jobId,
        toHighlightOutcomeCostRows(jobId, piece.seq, late, Date.now() - started),
      );
    });
    await this.book(
      jobId,
      toHighlightFailedCostRows(jobId, piece.seq, outcome, Date.now() - started),
    );
    return outcome;
  }

  /**
   * A cost that cannot be written never fails the unit: that would pay for the audio again. A
   * transcript's cost is written again by `persist`; the log line keeps the figures of the rest.
   */
  private async book(jobId: string, rows: readonly HighlightSpeechCostRow[]): Promise<void> {
    if (rows.length === 0) return;
    try {
      await this.repository.recordSpeechCosts(jobId, rows);
    } catch {
      const spent = rows.reduce((sum, row) => sum + Number(row.costMicroUsd ?? 0), 0);
      this.logger.error(
        `speech cost not booked jobId=${jobId} n=${String(rows.length)} costMicroUsd=${String(spent)}`,
      );
    }
  }
}
