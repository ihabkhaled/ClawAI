import { Injectable } from '@nestjs/common';

import { HighlightTranscriptionOutcomeKind } from '../../analysis/enums/highlight-transcription-outcome-kind.enum';
import type { HighlightTranscriptionClient } from '../../analysis/clients/highlight-transcription.client';
import type { HighlightTranscriptionOutcome } from '../../analysis/types/highlight-analysis.types';
import { HighlightLeaseLostError } from '../../contracts/errors/highlight-lease-lost.error';
import {
  HIGHLIGHT_GATEWAY_PATHS,
  HIGHLIGHT_GATEWAY_SPEECH_TIMEOUT_MS,
} from '../../gateway/constants/highlight-gateway.constants';
import { highlightGatewaySpeechReplySchema } from '../../gateway/schemas/highlight-gateway-reply.schema';
import { HighlightWorkerLeaseService } from '../services/highlight-worker-lease.service';
import { HighlightGatewayClient } from './highlight-gateway.client';

/**
 * The speech client of the highlight worker: the same contract as the in-process one, through the
 * gateway. One attempt a call; the engine retries a unit with backoff.
 */
@Injectable()
export class HighlightRemoteTranscriptionClient implements Pick<
  HighlightTranscriptionClient,
  'transcribe'
> {
  constructor(
    private readonly gateway: HighlightGatewayClient,
    private readonly leases: HighlightWorkerLeaseService,
  ) {}

  async transcribe(
    wav: Buffer,
    requestId: string,
    signal: AbortSignal,
  ): Promise<HighlightTranscriptionOutcome> {
    // `hl:<job>:<seq>`; the API builds its own id from the job and the number.
    const [, jobId = '', seq = ''] = requestId.split(':');
    const lease = this.leases.required(jobId);
    try {
      return await this.gateway.call(
        HIGHLIGHT_GATEWAY_PATHS.speech,
        { lease, seq: Number(seq), audioBase64: wav.toString('base64') },
        highlightGatewaySpeechReplySchema,
        { timeoutMs: HIGHLIGHT_GATEWAY_SPEECH_TIMEOUT_MS, signal },
      );
    } catch (error: unknown) {
      if (error instanceof HighlightLeaseLostError) throw error;
      return { kind: HighlightTranscriptionOutcomeKind.TRANSIENT };
    }
  }
}
