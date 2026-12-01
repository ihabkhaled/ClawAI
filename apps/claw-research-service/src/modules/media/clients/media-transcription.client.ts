import { Injectable } from '@nestjs/common';
import { assertSafeRequestUrl, declaredHost } from '@claw/shared-utilities';
import { z } from 'zod';

import { AppConfig } from '../../../app/config/app.config';
import {
  SPEECH_FILE_SERVICE_PATH,
  SPEECH_TRANSCRIBE_TIMEOUT_MS,
} from '../constants/media-speech.constants';
import { TranscribeMediaOutcome } from '../enums/transcribe-media-outcome.enum';
import type {
  MediaTranscriptionAnswer,
  MediaTranscriptionRequest,
} from '../types/media-speech.types';

const answerSchema = z.object({
  outcome: z.nativeEnum(TranscribeMediaOutcome),
  reason: z.string().max(64).nullable(),
  segments: z.array(z.object({ startSec: z.number().int().min(0), text: z.string() })).max(5_000),
  language: z.string().max(40).nullable(),
  provider: z.string().max(64).nullable(),
  model: z.string().max(200).nullable(),
  durationSeconds: z.number().min(0),
  costMicroUsd: z.number().int().min(0),
  costKnown: z.boolean(),
});

/**
 * file-service's platform-paid transcription of one recording (ADR-251). The provider walk, the
 * model choice and the price live there; research-service adds no provider. Throws when there is no
 * readable answer: the caller then counts the whole hold, because the call may have been billed.
 */
@Injectable()
export class MediaTranscriptionClient {
  async transcribe(request: MediaTranscriptionRequest): Promise<MediaTranscriptionAnswer> {
    const config = AppConfig.get();
    const url = `${config.FILE_SERVICE_URL}${SPEECH_FILE_SERVICE_PATH}`;
    assertSafeRequestUrl(url, declaredHost(config.FILE_SERVICE_URL));
    const response = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      headers: {
        Authorization: `Service ${config.INTER_SERVICE_AUTH_TOKEN}`,
        'Content-Type': 'application/json',
        // file-service ends every provider call before we stop waiting, so the cost reaches us.
        'x-caller-timeout-ms': String(SPEECH_TRANSCRIBE_TIMEOUT_MS),
      },
      body: JSON.stringify({
        requestId: request.requestId,
        fileName: request.fileName,
        mimeType: request.mimeType,
        contentBase64: request.bytes.toString('base64'),
        maxSeconds: request.maxSeconds,
        maxCostMicroUsd: request.maxCostMicroUsd,
      }),
      signal: AbortSignal.timeout(SPEECH_TRANSCRIBE_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Error(`transcribe-media answered HTTP ${String(response.status)}`);
    }
    return answerSchema.parse(await response.json());
  }
}
