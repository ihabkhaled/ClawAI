import { Injectable, Logger } from '@nestjs/common';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';

import { AppConfig } from '../../../../app/config/app.config';
import { TRANSCRIBE_CALLER_TIMEOUT_HEADER } from '../../../processing/constants/processing.constants';
import { transcribeReplySchema } from '../../../processing/schemas/processing.schemas';
import { readTranscribeRefusal } from '../../../processing/utilities/transcribe-refusal.utility';
import {
  HIGHLIGHT_STT_MIME,
  HIGHLIGHT_STT_PATH,
  HIGHLIGHT_STT_PAYER,
  HIGHLIGHT_STT_TIMEOUT_MS,
} from '../constants/highlight-analysis.constants';
import { HighlightTranscriptionOutcomeKind } from '../enums/highlight-transcription-outcome-kind.enum';
import type {
  HighlightSpeechHints,
  HighlightTranscriptionOutcome,
} from '../types/highlight-analysis.types';

/**
 * file-service `transcribe-chunk` (platform-paid, Service auth) under this producer's payer label.
 * One attempt per call: the engine retries a unit with backoff, so a failing provider is not
 * hammered. It states how long it waits, so file-service answers first. A call already sent is
 * never cut: the platform pays for it, so its late answer is handed to `onLate` to be booked.
 * Never logs audio or text.
 */
@Injectable()
export class HighlightTranscriptionClient {
  private readonly logger = new Logger(HighlightTranscriptionClient.name);

  async transcribe(
    wav: Buffer,
    requestId: string,
    signal: AbortSignal,
    onLate?: (outcome: HighlightTranscriptionOutcome) => void,
    hints?: HighlightSpeechHints,
  ): Promise<HighlightTranscriptionOutcome> {
    if (signal.aborted) return { kind: HighlightTranscriptionOutcomeKind.TRANSIENT };
    const answer = this.send(wav, requestId, hints);
    const first = await this.unlessAborted(answer, signal);
    if (first !== null) return first;
    // `send` never rejects.
    void answer.then((late) => onLate?.(late));
    return { kind: HighlightTranscriptionOutcomeKind.TRANSIENT };
  }

  /** The answer, or null as soon as the signal aborts. The request itself goes on. */
  private async unlessAborted(
    answer: Promise<HighlightTranscriptionOutcome>,
    signal: AbortSignal,
  ): Promise<HighlightTranscriptionOutcome | null> {
    let onAbort: () => void = () => {};
    const aborted = new Promise<null>((resolve) => {
      onAbort = (): void => resolve(null);
      signal.addEventListener('abort', onAbort, { once: true });
    });
    try {
      return await Promise.race([answer, aborted]);
    } finally {
      signal.removeEventListener('abort', onAbort);
    }
  }

  private async send(
    wav: Buffer,
    requestId: string,
    hints?: HighlightSpeechHints,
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
          [TRANSCRIBE_CALLER_TIMEOUT_HEADER]: String(HIGHLIGHT_STT_TIMEOUT_MS),
        },
        body: JSON.stringify({
          contentBase64: wav.toString('base64'),
          mimeType: HIGHLIGHT_STT_MIME,
          requestId,
          payer: HIGHLIGHT_STT_PAYER,
          // Only what the API role built; with none the body is what older callers sent.
          ...(hints?.languageHint === undefined ? {} : { languageHint: hints.languageHint }),
          ...(hints?.context === undefined ? {} : { context: hints.context }),
          ...(hints?.models === undefined || hints.models.length === 0
            ? {}
            : { models: hints.models }),
        }),
        signal: AbortSignal.timeout(HIGHLIGHT_STT_TIMEOUT_MS),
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
    if (refusal.isProviderRefused) {
      return { kind: HighlightTranscriptionOutcomeKind.PROVIDER_REFUSED, ...billed };
    }
    if (refusal.isBlocked) {
      return { kind: HighlightTranscriptionOutcomeKind.BLOCKED, ...billed };
    }
    return refusal.isPermanent
      ? { kind: HighlightTranscriptionOutcomeKind.REJECTED, ...billed }
      : { kind: HighlightTranscriptionOutcomeKind.TRANSIENT, ...billed };
  }
}
