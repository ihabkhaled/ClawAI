import { Inject, Injectable, Logger } from '@nestjs/common';

import {
  HIGHLIGHT_STT_MAX_WAV_BYTES,
  HIGHLIGHT_STT_MIN_CHUNK_MS,
  HIGHLIGHT_STT_REQUEST_PREFIX,
} from '../../analysis/constants/highlight-analysis.constants';
import { HighlightTranscriptionClient } from '../../analysis/clients/highlight-transcription.client';
import {
  highlightPieceSeq,
  maxHighlightPieces,
} from '../../analysis/utilities/highlight-speech-piece.utility';
import type { HighlightTranscriptionOutcome } from '../../analysis/types/highlight-analysis.types';
import { HIGHLIGHT_RESEARCH_PORT } from '../../contracts/constants/highlight-tokens.constants';
import type { ResearchPort } from '../../contracts/ports/highlight-research.port';
import { HighlightPlatformBudgetService } from '../../models/services/highlight-platform-budget.service';
import { HighlightTranscriptionOutcomeKind } from '../../analysis/enums/highlight-transcription-outcome-kind.enum';
import type { HighlightResearchNoteInput } from '../../contracts/types/highlight-research.types';
import {
  HIGHLIGHT_GATEWAY_MAX_SEARCHES_PER_JOB,
  HIGHLIGHT_GATEWAY_SPEECH_ATTEMPTS_PER_PIECE,
} from '../constants/highlight-gateway.constants';
import {
  HIGHLIGHT_GATEWAY_SEARCH_COUNTER,
  HIGHLIGHT_GATEWAY_SPEECH_COUNTER,
  HIGHLIGHT_GATEWAY_WAV_FORMAT,
  HIGHLIGHT_GATEWAY_WAV_HEADER_BYTES,
  HIGHLIGHT_GATEWAY_WAV_RIFF,
} from '../constants/highlight-gateway-source.constants';
import { HighlightGatewayCounterService } from '../services/highlight-gateway-counter.service';
import type {
  HighlightGatewayResearch,
  HighlightGatewaySpeech,
} from '../types/highlight-gateway.types';
import { highlightScopeRefusal } from '../utilities/highlight-gateway-refusal.utility';
import { HighlightGatewayLeaseManager } from './highlight-gateway-lease.manager';

/**
 * Web search and speech-to-text for a running job. Both are platform-paid, so each job has a count
 * ceiling, and speech also stops at the job's daily cap (Free or not); the search client sanitizes
 * the query again, and the speech route forwards only a WAV chunk under a request id the API builds.
 * A search has no known cost, so it counts against no cap.
 */
@Injectable()
export class HighlightGatewaySourceManager {
  private readonly logger = new Logger(HighlightGatewaySourceManager.name);

  constructor(
    private readonly leases: HighlightGatewayLeaseManager,
    private readonly counter: HighlightGatewayCounterService,
    private readonly transcription: HighlightTranscriptionClient,
    private readonly budget: HighlightPlatformBudgetService,
    @Inject(HIGHLIGHT_RESEARCH_PORT) private readonly research: ResearchPort,
  ) {}

  async search(
    body: HighlightGatewayResearch,
    signal: AbortSignal,
  ): Promise<{ notes: HighlightResearchNoteInput[] }> {
    const job = await this.leases.runningJob(body.lease);
    const isAllowed = await this.counter.admit(
      HIGHLIGHT_GATEWAY_SEARCH_COUNTER,
      job.id,
      HIGHLIGHT_GATEWAY_MAX_SEARCHES_PER_JOB,
    );
    if (!isAllowed) {
      this.logger.error(`the job used its search ceiling jobId=${job.id}`);
      return { notes: [] };
    }
    const notes = await this.research.search({
      query: body.query,
      userId: job.userId,
      jobId: job.id,
      language: body.language,
      signal,
    });
    return { notes };
  }

  async transcribe(
    body: HighlightGatewaySpeech,
    signal: AbortSignal,
  ): Promise<HighlightTranscriptionOutcome> {
    const job = await this.leases.runningJob(body.lease);
    const chunks = Math.ceil(job.durationMs / HIGHLIGHT_STT_MIN_CHUNK_MS) + 1;
    // A chunk is sent in pieces, each with its own number (`highlightPieceSeq`).
    if (body.seq >= highlightPieceSeq(chunks, 0)) {
      throw highlightScopeRefusal('past the end of this source');
    }
    const wav = Buffer.from(body.audioBase64, 'base64');
    if (!this.isWav(wav)) throw highlightScopeRefusal('not a WAV chunk');
    const isAllowed = await this.counter.admit(
      HIGHLIGHT_GATEWAY_SPEECH_COUNTER,
      job.id,
      maxHighlightPieces(job.durationMs) * HIGHLIGHT_GATEWAY_SPEECH_ATTEMPTS_PER_PIECE,
    );
    if (!isAllowed) throw highlightScopeRefusal('the job used its speech ceiling');
    // Its cost is recorded after the call, so this is a check, not a reservation: calls already
    // in flight may pass the cap by their own cost.
    if (await this.budget.isSpent(this.budget.bucketOf(job.planSlug))) {
      this.logger.error(`the daily budget is spent, no speech call jobId=${job.id}`);
      return { kind: HighlightTranscriptionOutcomeKind.TRANSIENT };
    }
    const requestId = `${HIGHLIGHT_STT_REQUEST_PREFIX}:${job.id}:${String(body.seq)}`;
    return this.transcription.transcribe(wav, requestId, signal);
  }

  private isWav(bytes: Buffer): boolean {
    return (
      bytes.length > HIGHLIGHT_GATEWAY_WAV_HEADER_BYTES &&
      bytes.length <= HIGHLIGHT_STT_MAX_WAV_BYTES &&
      bytes.toString('latin1', 0, 4) === HIGHLIGHT_GATEWAY_WAV_RIFF &&
      bytes.toString('latin1', 8, HIGHLIGHT_GATEWAY_WAV_HEADER_BYTES) ===
        HIGHLIGHT_GATEWAY_WAV_FORMAT
    );
  }
}
