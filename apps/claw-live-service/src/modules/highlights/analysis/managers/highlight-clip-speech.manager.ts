import { randomInt } from 'node:crypto';
import { join } from 'node:path';

import { Injectable, Logger } from '@nestjs/common';

import { HighlightLeaseLostError } from '../../contracts/errors/highlight-lease-lost.error';
import { HIGHLIGHT_CLIP_MAX_MS_CEILING } from '../../contracts/constants/highlight-limits.constants';
import type {
  HighlightClipSpeechPort,
  HighlightClipSpeechRequest,
  HighlightHeardPiece,
} from '../../render/types/highlight-clip-speech.types';
import { HIGHLIGHT_STT_PIECE_CONCURRENCY } from '../constants/highlight-analysis.constants';
import {
  HIGHLIGHT_CLIP_SPEECH_AUDIO_PREFIX,
  HIGHLIGHT_CLIP_SPEECH_MAX_WAV_BYTES,
} from '../constants/highlight-clip-speech.constants';
import { HighlightAnalysisFilesAdapter } from '../adapters/highlight-analysis-files.adapter';
import { HighlightTranscriptionClient } from '../clients/highlight-transcription.client';
import { HighlightTranscriptionOutcomeKind } from '../enums/highlight-transcription-outcome-kind.enum';
import { HighlightAnalysisRepository } from '../repositories/highlight-analysis.repository';
import { HighlightAnalysisPortsService } from '../services/highlight-analysis-ports.service';
import type {
  HighlightClipPiece,
  HighlightSpeechCostRow,
  HighlightTranscribedPiece,
  HighlightTranscriptionOutcome,
} from '../types/highlight-analysis.types';
import {
  highlightClipSpeechRequestId,
  toHighlightClipCostRows,
} from '../utilities/highlight-clip-speech-plan.utility';
import { withoutHighlightClockStamps } from '../utilities/highlight-piece-clock.utility';
import { highlightWavPauses } from '../utilities/highlight-speech-pause.utility';
import {
  highlightPiecePauses,
  planHighlightPieces,
  sliceHighlightWav,
} from '../utilities/highlight-speech-piece.utility';
import { toHighlightTranscribeResult } from '../utilities/highlight-transcribe-result.utility';
import { trimHighlightOverlap } from '../utilities/highlight-transcript-stitch.utility';
import { HighlightAssetManager } from '../managers/highlight-asset.manager';

/**
 * The clip speech port of the process that cuts media (the isolated worker, and `LIVE_ROLE=all`): the
 * clip's range of the SOURCE is cut into WAV pieces of at most 12 s at the pauses of that audio (the
 * same cutter TRANSCRIBE uses, through the media tool and so `highlightFfmpegInput`), each piece is sent
 * through the speech client (in the worker: the gateway, with a clip marker, so the API role picks the
 * model, the prompt and the hints), two at once. It sends no prompt, model or term of its own.
 *
 * Every call is paid for by the platform, so each answer is booked as a speech cost the moment it
 * arrives (a failed call as `hl-stt-failed:`), a sent request is never cut by an abort (its late reply is
 * booked), and the cost counts towards the platform's daily caps like TRANSCRIBE's. Any piece that is
 * not heard makes the whole answer `null`, and no further piece is sent: RENDER then captions the stored
 * transcript, because text is never invented and half a clip heard again would mix two transcripts.
 */
@Injectable()
export class HighlightClipSpeechManager implements HighlightClipSpeechPort {
  private readonly logger = new Logger(HighlightClipSpeechManager.name);

  constructor(
    private readonly ports: HighlightAnalysisPortsService,
    private readonly assets: HighlightAssetManager,
    private readonly files: HighlightAnalysisFilesAdapter,
    private readonly client: HighlightTranscriptionClient,
    private readonly repository: HighlightAnalysisRepository,
  ) {}

  async hearClip(
    request: HighlightClipSpeechRequest,
  ): Promise<readonly HighlightHeardPiece[] | null> {
    const durationMs = request.endMs - request.startMs;
    const isInRange =
      Number.isSafeInteger(request.startMs) &&
      Number.isSafeInteger(request.endMs) &&
      request.startMs >= 0 &&
      durationMs > 0 &&
      durationMs <= HIGHLIGHT_CLIP_MAX_MS_CEILING;
    if (!isInRange) return null;
    try {
      const pieces = await this.cut(request);
      return pieces === null ? null : await this.hearPieces(request, pieces);
    } catch (error: unknown) {
      // A lost lease and a cancel stop the unit; anything else is only a clip that is not heard again.
      if (error instanceof HighlightLeaseLostError || request.signal.aborted) throw error;
      this.logger.warn(`clip not heard again jobId=${request.jobId} clipId=${request.clipId}`);
      return null;
    }
  }

  /** The clip's audio from the source, cut into pieces at its pauses; null when it cannot be read. */
  private async cut(request: HighlightClipSpeechRequest): Promise<HighlightClipPiece[] | null> {
    const sourcePath = await this.assets.sourcePath(request.jobId);
    if (sourcePath === null) return null;
    const wav = await this.extract(request, sourcePath);
    if (wav === null) return null;
    const range = { startMs: request.startMs, endMs: request.endMs };
    const pauses = highlightWavPauses(wav, range.startMs);
    const ranges = planHighlightPieces(range, pauses ?? []);
    const pieces: HighlightClipPiece[] = [];
    for (const [index, piece] of ranges.entries()) {
      const audio =
        ranges.length === 1
          ? wav
          : sliceHighlightWav(wav, piece.startMs - range.startMs, piece.endMs - range.startMs);
      // A WAV that cannot be read cannot be cut: the stored transcript stays.
      if (audio === null) return null;
      pieces.push({ ...piece, index, wav: audio, pauses: highlightPiecePauses(pauses, piece) });
    }
    return pieces;
  }

  private async extract(
    request: HighlightClipSpeechRequest,
    sourcePath: string,
  ): Promise<Buffer | null> {
    const directory = await this.ports.workspace.jobDirectory(request.jobId);
    const outputPath = join(
      directory,
      `${HIGHLIGHT_CLIP_SPEECH_AUDIO_PREFIX}${request.clipId}.wav`,
    );
    try {
      await this.ports.tool.extractAudio(
        {
          sourcePath,
          outputPath,
          startMs: request.startMs,
          endMs: request.endMs,
          // Only names the partial file; the unit's own generation when the stage passes it.
          generation: request.generation ?? randomInt(1, 2_147_483_647),
        },
        request.signal,
      );
      return await this.files.readBounded(outputPath, HIGHLIGHT_CLIP_SPEECH_MAX_WAV_BYTES);
    } finally {
      await this.files.remove(outputPath);
    }
  }

  private async hearPieces(
    request: HighlightClipSpeechRequest,
    pieces: readonly HighlightClipPiece[],
  ): Promise<HighlightHeardPiece[] | null> {
    const heard: HighlightTranscribedPiece[] = [];
    for (let at = 0; at < pieces.length; at += HIGHLIGHT_STT_PIECE_CONCURRENCY) {
      const batch = pieces.slice(at, at + HIGHLIGHT_STT_PIECE_CONCURRENCY);
      const answers = await Promise.all(batch.map((piece) => this.hear(request, piece)));
      request.signal.throwIfAborted();
      for (const answer of answers) {
        if (answer === null) return null;
        heard.push(answer);
      }
    }
    return this.stitched(withoutHighlightClockStamps(heard));
  }

  /** The pieces' words in order. Two pieces cut without a pause share 1.5 s: the repeat is taken out. */
  private stitched(heard: readonly HighlightTranscribedPiece[]): HighlightHeardPiece[] {
    const lines: HighlightHeardPiece[] = [];
    let previous: HighlightHeardPiece | null = null;
    for (const piece of heard) {
      const text =
        previous !== null && previous.endMs > piece.startMs
          ? trimHighlightOverlap(previous.text, piece.text)
          : piece.text;
      const line: HighlightHeardPiece = {
        startMs: piece.startMs,
        endMs: piece.endMs,
        text,
        language: piece.language,
        pauses: piece.pauses ?? undefined,
      };
      previous = line;
      if (text !== '') lines.push(line);
    }
    return lines;
  }

  /** One piece: a passing failure is asked once more. Null when it was not heard. */
  private async hear(
    request: HighlightClipSpeechRequest,
    piece: HighlightClipPiece,
  ): Promise<HighlightTranscribedPiece | null> {
    const started = Date.now();
    const first = await this.ask(request, piece);
    const isBusy =
      first.kind === HighlightTranscriptionOutcomeKind.TRANSIENT && !request.signal.aborted;
    const outcome = isBusy ? await this.ask(request, piece) : first;
    return outcome.kind === HighlightTranscriptionOutcomeKind.OK
      ? toHighlightTranscribeResult(
          request.jobId,
          { seq: piece.index, startMs: piece.startMs, endMs: piece.endMs },
          outcome.reply,
          Date.now() - started,
          piece.pauses,
        )
      : null;
  }

  /** One call, booked when its reply arrives; a reply that comes after the abort is booked too. */
  private async ask(
    request: HighlightClipSpeechRequest,
    piece: HighlightClipPiece,
  ): Promise<HighlightTranscriptionOutcome> {
    const started = Date.now();
    const rowsOf = (outcome: HighlightTranscriptionOutcome): HighlightSpeechCostRow[] =>
      toHighlightClipCostRows(
        request.jobId,
        request.clipId,
        piece.index,
        outcome,
        Date.now() - started,
      );
    const outcome = await this.client.transcribe(
      piece.wav,
      highlightClipSpeechRequestId(request.jobId, request.clipId, piece.index),
      request.signal,
      (late) => {
        // The clip stopped waiting, but the call was sent and is paid for.
        void this.book(request.jobId, rowsOf(late));
      },
    );
    await this.book(request.jobId, rowsOf(outcome));
    return outcome;
  }

  /** A cost that cannot be written never fails the clip: the log line keeps the figures. */
  private async book(jobId: string, rows: readonly HighlightSpeechCostRow[]): Promise<void> {
    if (rows.length === 0) return;
    try {
      await this.repository.recordSpeechCosts(jobId, rows);
    } catch {
      const spent = rows.reduce((sum, row) => sum + Number(row.costMicroUsd ?? 0), 0);
      this.logger.error(
        `clip speech cost not booked jobId=${jobId} n=${String(rows.length)} costMicroUsd=${String(spent)}`,
      );
    }
  }
}
