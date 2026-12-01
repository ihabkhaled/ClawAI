import { Injectable, Logger } from '@nestjs/common';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';

import { AppConfig } from '../../../app/config/app.config';
import {
  AUDIO_CHUNK_MIME,
  TRANSCRIBE_CALLER_TIMEOUT_HEADER,
  TRANSCRIBE_CHUNK_PATH,
  TRANSCRIBE_RETRY_DELAYS_MS,
  TRANSCRIBE_TIMEOUT_MS,
} from '../constants/processing.constants';
import { transcribeReplySchema } from '../schemas/processing.schemas';
import type { TranscribeAttempts, TranscribeTry } from '../types/processing.types';
import { readTranscribeRefusal } from '../utilities/transcribe-refusal.utility';

/**
 * file-service `POST /api/v1/internal/files/transcribe-chunk` (platform-paid, Service
 * auth). 20 s timeout, stated to file-service so it answers first (a call that never answered then
 * comes back as an estimate), two retries with backoff; a permanent refusal (400, 413, 422) is never
 * sent again. A null reply makes the worker record a gap instead of inventing text. What any try
 * was billed for without giving a transcript comes back in `failedAttempts`.
 */
@Injectable()
export class TranscriptionAdapter {
  private readonly logger = new Logger(TranscriptionAdapter.name);

  async transcribe(wav: Buffer, requestId: string): Promise<TranscribeAttempts> {
    const delays = [0, ...TRANSCRIBE_RETRY_DELAYS_MS];
    const failedAttempts: TranscribeAttempts['failedAttempts'] = [];
    for (const [index, delay] of delays.entries()) {
      if (delay > 0) await new Promise((done) => setTimeout(done, delay));
      const tried = await this.attempt(wav, requestId);
      failedAttempts.push(...tried.failedAttempts);
      if (tried.reply) return { reply: tried.reply, failedAttempts };
      this.logger.warn(`transcribe-chunk attempt ${String(index + 1)} failed for ${requestId}`);
      if (tried.isPermanent) break;
    }
    return { reply: null, failedAttempts };
  }

  private async attempt(wav: Buffer, requestId: string): Promise<TranscribeTry> {
    const none: TranscribeTry = { reply: null, isPermanent: false, failedAttempts: [] };
    const app = AppConfig.get();
    const url = `${app.FILE_SERVICE_URL}${TRANSCRIBE_CHUNK_PATH}`;
    assertSafeRequestUrl(url, declaredHost(app.FILE_SERVICE_URL));
    try {
      const response = await fetch(url, {
        method: 'POST',
        redirect: 'error',
        headers: {
          'content-type': 'application/json',
          Authorization: `Service ${app.INTER_SERVICE_AUTH_TOKEN}`,
          'x-request-id': requestId,
          [TRANSCRIBE_CALLER_TIMEOUT_HEADER]: String(TRANSCRIBE_TIMEOUT_MS),
        },
        body: JSON.stringify({
          contentBase64: wav.toString('base64'),
          mimeType: AUDIO_CHUNK_MIME,
          requestId,
        }),
        signal: AbortSignal.timeout(TRANSCRIBE_TIMEOUT_MS),
      });
      if (!response.ok) return { reply: null, ...(await readTranscribeRefusal(response)) };
      const parsed = transcribeReplySchema.safeParse(await response.json().catch(() => null));
      return parsed.success
        ? { ...none, reply: parsed.data, failedAttempts: parsed.data.failedAttempts ?? [] }
        : none;
    } catch {
      return none;
    }
  }
}
