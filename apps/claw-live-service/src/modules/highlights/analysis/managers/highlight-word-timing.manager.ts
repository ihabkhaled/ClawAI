import type { HighlightPolicySettings } from '@claw/shared-types';
import { Injectable, Logger } from '@nestjs/common';

import { HighlightUnitOutcomeKind } from '../../contracts/enums/highlight-unit-outcome-kind.enum';
import type { UnitOutcome } from '../../contracts/types/highlight-stage.types';
import { HIGHLIGHT_WORD_TIMING_UNIT_BUDGET_MS } from '../constants/highlight-word-timing.constants';
import { highlightTranscribeUnitResultSchema } from '../schemas/highlight-analysis-unit.schema';
import { HighlightWordAlignerService } from '../services/highlight-word-aligner.service';
import type {
  HighlightSpeechPiece,
  HighlightTranscribedPiece,
} from '../types/highlight-analysis.types';
import {
  highlightAlignSamples,
  highlightWordStopsOf,
  highlightWordTokens,
  isHighlightWordTimingOn,
  needsHighlightWordTimes,
} from '../utilities/highlight-word-timing.utility';

/**
 * Exact times for the full stops inside a transcribed piece, by aligning its own words to its own
 * audio on this CPU (ADR-247). No provider call and no charge. It never fails a unit: with the
 * switch off, no model, a slow or broken aligner or words that do not fit, a piece is stored as it
 * was and the cutter estimates the place as before.
 */
@Injectable()
export class HighlightWordTimingManager {
  private readonly logger = new Logger(HighlightWordTimingManager.name);

  constructor(private readonly aligner: HighlightWordAlignerService) {}

  async timed(
    config: HighlightPolicySettings,
    jobId: string,
    heard: readonly HighlightSpeechPiece[],
    outcome: UnitOutcome,
    signal: AbortSignal,
  ): Promise<UnitOutcome> {
    if (outcome.kind !== HighlightUnitOutcomeKind.DONE || !isHighlightWordTimingOn(config)) {
      return outcome;
    }
    try {
      const { pieces } = highlightTranscribeUnitResultSchema.parse(outcome.result);
      const audio = new Map(heard.map((piece) => [piece.seq, piece.wav]));
      const within = AbortSignal.any([
        signal,
        AbortSignal.timeout(HIGHLIGHT_WORD_TIMING_UNIT_BUDGET_MS),
      ]);
      const timed: HighlightTranscribedPiece[] = [];
      for (const piece of pieces) {
        timed.push(await this.withStops(piece, audio.get(piece.seq), within));
      }
      this.report(jobId, timed);
      return { ...outcome, result: { pieces: timed } };
    } catch {
      this.logger.warn(`word timing skipped jobId=${jobId}`);
      return outcome;
    }
  }

  private async withStops(
    piece: HighlightTranscribedPiece,
    wav: Buffer | undefined,
    signal: AbortSignal,
  ): Promise<HighlightTranscribedPiece> {
    // The vendor's own word times were stored with the piece: nothing to compute.
    if (piece.wordStops !== undefined) return piece;
    if (wav === undefined || !needsHighlightWordTimes(piece)) return piece;
    const samples = highlightAlignSamples(wav);
    if (samples === null) return piece;
    const tokens = highlightWordTokens(piece.text);
    const times = await this.aligner.align(samples, tokens, signal);
    if (times === null) return piece;
    const wordStops = highlightWordStopsOf(piece, tokens, times);
    return wordStops.length === 0 ? piece : { ...piece, wordStops };
  }

  /** Counts only: never a word of the transcript. */
  private report(jobId: string, pieces: readonly HighlightTranscribedPiece[]): void {
    const wanted = pieces.filter((piece) => needsHighlightWordTimes(piece)).length;
    if (wanted === 0) return;
    const stops = pieces.reduce((sum, piece) => sum + (piece.wordStops?.length ?? 0), 0);
    const timed = pieces.filter((piece) => (piece.wordStops?.length ?? 0) > 0).length;
    this.logger.log(
      `word timing jobId=${jobId} seq=${String(pieces.at(0)?.seq ?? -1)} timed=${String(timed)}/${String(wanted)} stops=${String(stops)}`,
    );
  }
}
