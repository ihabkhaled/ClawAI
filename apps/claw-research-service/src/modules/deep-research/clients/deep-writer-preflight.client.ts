import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { HttpMethod } from '@claw/shared-types';
import { declaredHost, httpRequest } from '@claw/shared-utilities';

import { AppConfig } from '../../../app/config/app.config';
import { BusinessException } from '../../../common/errors/business.exception';
import {
  DEEP_ADMISSION_UNAVAILABLE_CODE,
  DEEP_ADMISSION_UNAVAILABLE_MESSAGE_KEY,
  DEEP_WRITER_PREFLIGHT_PATH,
} from '../constants/deep-admission.constants';
import { DeepAdmissionLimitsService } from '../services/deep-admission-limits.service';
import type { DeepJobModelChoice } from '../types/deep-admission.types';

const REFUSAL_STATUSES: ReadonlySet<number> = new Set([
  HttpStatus.BAD_REQUEST,
  HttpStatus.FORBIDDEN,
  HttpStatus.TOO_MANY_REQUESTS,
]);

function textOf(value: unknown, fallback: string): string {
  return typeof value === 'string' && value !== '' ? value : fallback;
}

/**
 * Asks chat-service whether a user can pay for the report a model would write (rule 46): the model is offered and on
 * their plan, and their remaining token allowance covers the estimate. A refusal comes back unchanged (same code and
 * message key as a chat start). No answer is "unknown", never a yes: a job that cannot be written is not started.
 */
@Injectable()
export class DeepWriterPreflightClient {
  private readonly logger = new Logger(DeepWriterPreflightClient.name);

  constructor(private readonly limits: DeepAdmissionLimitsService) {}

  async assertCanWrite(userId: string, model: DeepJobModelChoice): Promise<void> {
    const { CHAT_SERVICE_URL, INTER_SERVICE_AUTH_TOKEN } = AppConfig.get();
    let response;
    try {
      response = await httpRequest<unknown>({
        url: `${CHAT_SERVICE_URL}${DEEP_WRITER_PREFLIGHT_PATH}`,
        method: HttpMethod.POST,
        headers: { Authorization: `Service ${INTER_SERVICE_AUTH_TOKEN}` },
        body: { userId, provider: model.provider, model: model.model },
        timeoutMs: this.limits.current().allowanceTimeoutMs,
        allowedHosts: declaredHost(CHAT_SERVICE_URL),
      });
    } catch (error) {
      this.logger.warn(
        `research.deep writer preflight no answer: ${error instanceof Error ? error.message : 'unknown'}`,
      );
      throw this.unavailable();
    }
    if (response.ok) {
      return;
    }
    if (REFUSAL_STATUSES.has(response.status)) {
      const body = (
        typeof response.data === 'object' && response.data !== null ? response.data : {}
      ) as Record<string, unknown>;
      const details = body['details'];
      throw new BusinessException(
        textOf(body['messageKey'], 'deepResearch.allowanceTooSmall'),
        textOf(body['code'], 'DEEP_RESEARCH_ALLOWANCE_TOO_SMALL'),
        response.status,
        typeof details === 'object' && details !== null
          ? (details as Record<string, unknown>)
          : undefined,
      );
    }
    this.logger.warn(`research.deep writer preflight status=${String(response.status)}`);
    throw this.unavailable();
  }

  private unavailable(): BusinessException {
    return new BusinessException(
      DEEP_ADMISSION_UNAVAILABLE_MESSAGE_KEY,
      DEEP_ADMISSION_UNAVAILABLE_CODE,
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }
}
