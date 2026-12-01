import { Injectable, Logger } from '@nestjs/common';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';

import { AppConfig } from '../../../../app/config/app.config';
import { transcribeReplySchema } from '../../../processing/schemas/processing.schemas';
import { readTranscribeRefusal } from '../../../processing/utilities/transcribe-refusal.utility';
import {
  HIGHLIGHT_STT_MIME,
  HIGHLIGHT_STT_PATH,
  HIGHLIGHT_STT_PAYER,
  HIGHLIGHT_STT_TIMEOUT_MS,
} from '../constants/highlight-analysis.constants';
import { HighlightTranscriptionOutcomeKind } from '../enums/highlight-transcription-outcome-kind.enum';
import type { HighlightTranscriptionOutcome } from '../types/highlight-analysis.types';

/**
 * file-service `transcribe-chunk` (platform-paid, Service auth) under this producer's payer label.
 * One attempt per call: the engine retries a unit with backoff, so a failing provider is not
 * hammered. Never logs audio or text.
 */
@Injectable()
export class HighlightTranscriptionClient {
  private readonly logger = new Logger(HighlightTranscriptionClient.name);

  async transcribe(
    wav: Buffer,
    requestId: string,
    signal: AbortSignal,
  ): Promise<HighlightTranscriptionOutcome> {
    const app = AppConfig.get();
    const url = `${app.FILE_SERVICE_URL}${HIGHLIGHT_STT_PATH}`;
    assertSafeRequestUrl(url, declaredHost(app.FILE_SERVICE_URL));
    try {
      const response = await fetch(url, {
        method: 'POST',
        redirect: 'error',
        headers: {
          'content-type': 'application/json',
          Authorization: `Service ${app.INTER_SERVICE_AUTH_TOKEN}`,
          'x-request-id': requestId,
        },
        body: JSON.stringify({
          contentBase64: wav.toString('base64'),
          mimeType: HIGHLIGHT_STT_MIME,
          requestId,
          payer: HIGHLIGHT_STT_PAYER,
        }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(HIGHLIGHT_STT_TIMEOUT_MS)]),
      });
      if (!response.ok) {
        this.logger.warn(`transcribe-chunk ${requestId} status=${String(response.status)}`);
        return await this.refusalOutcome(response);
      }
      const parsed = transcribeReplySchema.safeParse(await response.json().catch(() => null));
      return parsed.success
        ? { kind: HighlightTranscriptionOutcomeKind.OK, reply: parsed.data }
        : { kind: HighlightTranscriptionOutcomeKind.TRANSIENT };
    } catch {
      this.logger.warn(`transcribe-chunk ${requestId} got no answer`);
      return { kind: HighlightTranscriptionOutcomeKind.TRANSIENT };
    }
  }

  private async refusalOutcome(response: Response): Promise<HighlightTranscriptionOutcome> {
    const refusal = await readTranscribeRefusal(response);
    const billed =
      refusal.failedAttempts.length > 0 ? { failedAttempts: refusal.failedAttempts } : {};
    if (refusal.isBlocked) {
      return { kind: HighlightTranscriptionOutcomeKind.BLOCKED, ...billed };
    }
    return refusal.isPermanent
      ? { kind: HighlightTranscriptionOutcomeKind.REJECTED, ...billed }
      : { kind: HighlightTranscriptionOutcomeKind.TRANSIENT, ...billed };
  }
}
