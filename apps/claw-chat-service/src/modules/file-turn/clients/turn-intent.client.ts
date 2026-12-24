import { Injectable, Logger } from '@nestjs/common';
import type { TurnIntentPayload } from '@claw/shared-types';

import { AppConfig } from '../../../app/config/app.config';
import { buildInterServiceAuthHeader, httpRequest } from '../../../common/utilities';
import { turnIntentField } from '../../chat-messages/utilities/turn-intent.utility';
import { TURN_INTENT_PATH } from '../constants/file-turn.constants';
import type { TurnIntentQuestion } from '../types/turn-intent-question.types';

/** Routing's reading of a send that never goes through `message.created` (Compare, the labs). */
@Injectable()
export class TurnIntentClient {
  private readonly logger = new Logger(TurnIntentClient.name);

  /** Undefined when routing cannot answer in time: the caller then decides as it did before. */
  async read(question: TurnIntentQuestion, waitMs: number): Promise<TurnIntentPayload | undefined> {
    try {
      const response = await httpRequest<{ turnIntent?: unknown }>({
        url: `${AppConfig.get().ROUTING_SERVICE_URL}${TURN_INTENT_PATH}`,
        method: 'POST',
        headers: { Authorization: buildInterServiceAuthHeader() },
        body: question,
        timeoutMs: waitMs,
      });
      return response.ok ? turnIntentField(response.data.turnIntent).turnIntent : undefined;
    } catch (error: unknown) {
      this.logger.warn(`read: ${error instanceof Error ? error.message : 'error'}`);
      return undefined;
    }
  }
}
