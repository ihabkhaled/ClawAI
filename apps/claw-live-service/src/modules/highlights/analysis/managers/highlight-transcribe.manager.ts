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
import { HIGHLIGHT_FIRST_PHASE } from '../../contracts/constants/highlight-engine.constants';
import {
  HIGHLIGHT_STT_AUDIO_PREFIX,
  HIGHLIGHT_STT_MAX_WAV_BYTES,
  HIGHLIGHT_STT_PROBE_TIMEOUT_MS,
  HIGHLIGHT_STT_REQUEST_PREFIX,
  HIGHLIGHT_TRANSCRIBE_UNIT_PREFIX,
} from '../constants/highlight-analysis.constants';
import { HighlightAnalysisFilesAdapter } from '../adapters/highlight-analysis-files.adapter';
import { HighlightTranscriptionClient } from '../clients/highlight-transcription.client';
import { HighlightTranscriptionOutcomeKind } from '../enums/highlight-transcription-outcome-kind.enum';
import { HighlightAnalysisRepository } from '../repositories/highlight-analysis.repository';
import {
  highlightAudioChunkSchema,
  highlightTranscribeUnitResultSchema,
} from '../schemas/highlight-analysis-unit.schema';
import { HighlightAnalysisPortsService } from '../services/highlight-analysis-ports.service';
import type { HighlightAudioChunk } from '../types/highlight-analysis.types';
import {
  planHighlightChunks,
  quietHighlightSeconds,
} from '../utilities/highlight-chunk-plan.utility';
import { readHighlightSignals } from '../utilities/highlight-signal-read.utility';
import { highlightWavPauses } from '../utilities/highlight-speech-pause.utility';
import { toHighlightTranscribeResult } from '../utilities/highlight-transcribe-result.utility';
import { trimHighlightOverlap } from '../utilities/highlight-transcript-stitch.utility';
import { HighlightAssetManager } from './highlight-asset.manager';

/**
 * One TRANSCRIBE chunk of at most 29 seconds, cut at the pauses SCAN measured. A failed chunk is a
 * gap: text is never invented.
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
    return this.transcribe(ctx.job.id, chunk, wav, signal);
  }

  /** The segment (stitched to its neighbours) and the platform's cost, in the unit's commit. */
  async persist(tx: FencedTx, jobId: string, stored: unknown): Promise<void> {
    const { cost, ...segment } = highlightTranscribeUnitResultSchema.parse(stored);
    await this.repository.recordTranscriptionCost(tx, jobId, cost);
    const previous = await this.repository.findSegment(tx, jobId, segment.seq - 1);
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
    const next = await this.repository.findSegment(tx, jobId, current.seq + 1);
    if (next === null || next.startMs >= current.endMs) return;
    const trimmed = trimHighlightOverlap(text, next.text);
    if (trimmed === next.text) return;
    await (trimmed === ''
      ? this.repository.removeSegment(tx, jobId, next.seq)
      : this.repository.setSegmentText(tx, jobId, next.seq, trimmed));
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

  private async transcribe(
    jobId: string,
    chunk: HighlightAudioChunk,
    wav: Buffer,
    signal: AbortSignal,
  ): Promise<UnitOutcome> {
    const started = Date.now();
    const requestId = `${HIGHLIGHT_STT_REQUEST_PREFIX}:${jobId}:${String(chunk.seq)}`;
    const outcome = await this.client.transcribe(wav, requestId, signal);
    if (outcome.kind === HighlightTranscriptionOutcomeKind.OK) {
      const latencyMs = Date.now() - started;
      // Speech-to-text gives no word times: where the voice stops is measured on the same audio.
      const pauses = highlightWavPauses(wav, chunk.startMs);
      return {
        kind: HighlightUnitOutcomeKind.DONE,
        result: toHighlightTranscribeResult(jobId, chunk, outcome.reply, latencyMs, pauses),
      };
    }
    this.logger.warn(`chunk not transcribed jobId=${jobId} seq=${String(chunk.seq)}`);
    const errorCode = HighlightErrorCode.HIGHLIGHT_TRANSCRIPTION_FAILED;
    return outcome.kind === HighlightTranscriptionOutcomeKind.REJECTED
      ? { kind: HighlightUnitOutcomeKind.FAIL, errorCode }
      : { kind: HighlightUnitOutcomeKind.RETRY, errorCode };
  }
}
