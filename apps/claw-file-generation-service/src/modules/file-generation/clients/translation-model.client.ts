import { randomUUID } from 'node:crypto';

import { HttpStatus } from '@nestjs/common';
import { FileErrorCode, PaygSurface } from '@claw/shared-types';

import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader, httpPost } from '../../../common/utilities';
import {
  type TranslationModelPort,
  type TranslationModelRequest,
  type TranslationModelResponse,
  TranslationReason,
} from '../../document-translation';
import { TranslationError } from '../../document-translation/errors/translation.error';
import {
  TRANSLATION_GENERATE_PATH,
  TRANSLATION_MAX_OUTPUT_TOKENS,
  TRANSLATION_MIN_OUTPUT_TOKENS,
  TRANSLATION_SYSTEM_PROMPT,
  TRANSLATION_TOKENS_PER_SEGMENT,
  TRANSLATION_WORKFLOW,
} from '../constants/translation-model.constants';
import {
  chatGenerateReplySchema,
  translatedSegmentsSchema,
} from '../schemas/translation-reply.schema';

/**
 * The model behind a document translation: chat-service's internal generate, on the model the caller
 * picked. Under the FILE_GENERATION surface chat settles the credit of a per-token provider and does
 * NOT count the token quota; `createQuotaTokenMeter` counts that, so nothing is charged twice.
 */
export class TranslationModelClient implements TranslationModelPort {
  async translate(request: TranslationModelRequest): Promise<TranslationModelResponse> {
    const { requestId, segments, signal, targetLanguage, userId, writer } = request;
    if (writer === undefined) {
      throw this.unavailable();
    }
    const reply = await httpPost<unknown>(
      `${AppConfig.get().CHAT_SERVICE_URL}${TRANSLATION_GENERATE_PATH}`,
      {
        userId,
        // One id per call: the id keys the credit hold, and a job makes many calls.
        requestId: `${requestId}:${randomUUID()}`,
        surface: PaygSurface.FILE_GENERATION,
        provider: writer.provider,
        model: writer.model,
        systemPrompt: TRANSLATION_SYSTEM_PROMPT,
        userPrompt: JSON.stringify({ targetLanguage, segments }),
        maxTokens: this.outputTokens(segments),
        workflow: TRANSLATION_WORKFLOW,
      },
      // The job's own signal ends it (doctranslate.timeoutMs).
      { headers: { Authorization: buildInterServiceAuthHeader() }, timeout: 0, signal },
    ).catch((error: unknown) => {
      throw this.refusal(error);
    });
    const { content, provider, model, inputTokens, outputTokens, settledReservationIds } =
      chatGenerateReplySchema.parse(reply);
    return {
      segments: this.segmentsOf(content),
      inputTokens: inputTokens ?? 0,
      outputTokens: outputTokens ?? 0,
      provider,
      model,
      settledReservationIds,
    };
  }

  /** An answer that is not the JSON asked for counts as "nothing answered": it was paid, so it is recorded. */
  private segmentsOf(content: string): TranslationModelResponse['segments'] {
    const json = content.slice(content.indexOf('{'), content.lastIndexOf('}') + 1);
    try {
      return translatedSegmentsSchema.parse(JSON.parse(json)).segments;
    } catch {
      return [];
    }
  }

  /** Generous: a script outside Latin takes up to a token per character, and a cut answer is asked again. */
  private outputTokens(segments: TranslationModelRequest['segments']): number {
    const room = segments.reduce(
      (sum, { text }) => sum + text.length * 2 + TRANSLATION_TOKENS_PER_SEGMENT,
      TRANSLATION_MIN_OUTPUT_TOKENS,
    );
    return Math.min(TRANSLATION_MAX_OUTPUT_TOKENS, room);
  }

  /** No credit ends the job at once; anything else is a call the translator may try again. */
  private refusal(error: unknown): unknown {
    const response: unknown = Reflect.get(Object(error), 'response');
    return Reflect.get(Object(response), 'status') === HttpStatus.PAYMENT_REQUIRED
      ? new TranslationError(FileErrorCode.CREDIT, TranslationReason.NO_ALLOWANCE)
      : error;
  }

  private unavailable(): TranslationError {
    return new TranslationError(
      FileErrorCode.ENGINE_UNAVAILABLE,
      TranslationReason.MODEL_UNAVAILABLE,
    );
  }
}
