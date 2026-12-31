import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import {
  type DeepResearchAdmissionResult,
  type DeepResearchAllowanceSnapshot,
  type DeepResearchExtendRequest,
  type DeepResearchExtendResult,
  type DeepResearchMoneyView,
  type DeepResearchQuoteAnswer,
  DeepResearchSettlement,
  type DeepResearchSettleRequest,
  HttpMethod,
} from '@claw/shared-types';
import { declaredHost, httpRequest } from '@claw/shared-utilities';
import type { ZodType } from 'zod';

import { AppConfig } from '../../../app/config/app.config';
import {
  DEEP_ALLOWANCE_ADMIT_PATH,
  DEEP_ALLOWANCE_EXTEND_PATH,
  DEEP_ALLOWANCE_MONEY_PATH,
  DEEP_ALLOWANCE_OUTAGE_STATUSES,
  DEEP_ALLOWANCE_QUOTE_PATH,
  DEEP_ALLOWANCE_RELEASED_REQUEST_CODE,
  DEEP_ALLOWANCE_SETTLE_PATH,
  DEEP_ALLOWANCE_SNAPSHOT_PATH,
  DEEP_ALLOWANCE_UNKNOWN_REQUEST_CODE,
} from '../constants/deep-admission.constants';
import { DeepAllowanceRequestReleasedError } from '../errors/deep-allowance-request-released.error';
import { DeepAllowanceUnavailableError } from '../errors/deep-allowance-unavailable.error';
import { DeepAllowanceUnknownRequestError } from '../errors/deep-allowance-unknown-request.error';
import {
  admissionResultSchema,
  allowanceSnapshotSchema,
  extendAnswerSchema,
  moneyAnswerSchema,
  quoteAnswerSchema,
} from '../schemas/deep-allowance.schema';
import { DeepAdmissionLimitsService } from '../services/deep-admission-limits.service';
import type {
  DeepAllowanceClientApi,
  DeepAllowanceMoneyRequest,
} from '../types/deep-admission.types';

function answerCode(answer: unknown): unknown {
  return typeof answer === 'object' && answer !== null
    ? (answer as { code?: unknown }).code
    : undefined;
}

function refundIsPending(answer: unknown): boolean {
  return (
    typeof answer === 'object' &&
    answer !== null &&
    'refundPending' in answer &&
    answer.refundPending === true
  );
}

/**
 * The typed client of auth-service's Deep research allowance (CONTRACTS section 3): admit, settle and
 * the snapshot. It never decides anything. A call that gets no readable answer throws
 * `DeepAllowanceUnavailableError` and the caller treats that as "unknown", never as a yes. The service
 * token is the only credential; nothing but ids and a yes or no travels.
 */
@Injectable()
export class DeepAllowanceClient implements DeepAllowanceClientApi {
  private readonly logger = new Logger(DeepAllowanceClient.name);

  constructor(@Optional() private readonly limits?: DeepAdmissionLimitsService) {}

  admit(input: {
    userId: string;
    requestId: string;
    confirmedPaid: boolean;
    budgetMicroUsd?: number;
    secondLimitMicroUsd?: number;
    pricePolicyVersion?: number;
  }): Promise<DeepResearchAdmissionResult> {
    return this.call(HttpMethod.POST, DEEP_ALLOWANCE_ADMIT_PATH, admissionResultSchema, input);
  }

  /**
   * Idempotent at auth-service. A RELEASE of an unknown request id (nothing held) is done. A CONSUME of an
   * unknown id throws `DeepAllowanceUnknownRequestError` (404): the caller alerts and stops, it never loops.
   * A RELEASE of a young pending claim answers 409: `DeepAllowanceUnavailableError`, retried later.
   */
  async settle(input: DeepResearchSettleRequest): Promise<void> {
    const releasing = input.settlement === DeepResearchSettlement.RELEASE;
    try {
      const answer = await this.send(HttpMethod.POST, DEEP_ALLOWANCE_SETTLE_PATH, input, releasing);
      if (refundIsPending(answer)) {
        // The refund could not move yet: the RELEASE stays owed and is sent again.
        throw new DeepAllowanceUnavailableError('refund pending', false);
      }
    } catch (error) {
      if (error instanceof DeepAllowanceUnknownRequestError) {
        throw new DeepAllowanceUnknownRequestError(input.requestId);
      }
      throw error;
    }
  }

  /** The options on sale and the limits one person can accept. Reads only. */
  quote(input: { userId: string; pricePolicyVersion: number }): Promise<DeepResearchQuoteAnswer> {
    return this.call(HttpMethod.POST, DEEP_ALLOWANCE_QUOTE_PATH, quoteAnswerSchema, input);
  }

  /** The money of one job as its owner sees it; null when auth-service cannot work it out. */
  async money(input: DeepAllowanceMoneyRequest): Promise<DeepResearchMoneyView | null> {
    const answer = await this.call(
      HttpMethod.POST,
      DEEP_ALLOWANCE_MONEY_PATH,
      moneyAnswerSchema,
      input,
    );
    return answer.money;
  }

  /**
   * Asks for more budget for a paused job. The same approval key always gets the same answer and one charge, so a
   * throw (no answer, or one that cannot be read) means "unknown": ask again with the same key.
   */
  extend(input: DeepResearchExtendRequest): Promise<DeepResearchExtendResult> {
    return this.call(HttpMethod.POST, DEEP_ALLOWANCE_EXTEND_PATH, extendAnswerSchema, input);
  }

  allowance(userId: string): Promise<DeepResearchAllowanceSnapshot> {
    return this.call(
      HttpMethod.GET,
      `${DEEP_ALLOWANCE_SNAPSHOT_PATH}/${encodeURIComponent(userId)}`,
      allowanceSnapshotSchema,
    );
  }

  private async call<T>(
    method: HttpMethod,
    path: string,
    schema: ZodType<T>,
    body?: unknown,
  ): Promise<T> {
    const data = await this.send(method, path, body, false);
    const parsed = schema.safeParse(data);
    if (!parsed.success) {
      this.logger.error(`research.deep allowance ${path} answered something unreadable`);
      throw new DeepAllowanceUnavailableError('unreadable answer');
    }
    return parsed.data;
  }

  private async send(
    method: HttpMethod,
    path: string,
    body: unknown,
    notFoundIsDone: boolean,
  ): Promise<unknown> {
    const { AUTH_SERVICE_URL, INTER_SERVICE_AUTH_TOKEN } = AppConfig.get();
    const timeoutMs = this.limits?.current().allowanceTimeoutMs;
    let response;
    try {
      response = await httpRequest<unknown>({
        url: `${AUTH_SERVICE_URL}${path}`,
        method,
        headers: { Authorization: `Service ${INTER_SERVICE_AUTH_TOKEN}` },
        ...(body === undefined ? {} : { body }),
        ...(timeoutMs === undefined ? {} : { timeoutMs }),
        allowedHosts: declaredHost(AUTH_SERVICE_URL),
      });
    } catch (error) {
      this.logger.warn(
        `research.deep allowance ${path} no answer: ${error instanceof Error ? error.message : 'unknown'}`,
      );
      throw new DeepAllowanceUnavailableError('no answer');
    }
    if (response.ok) {
      return response.data;
    }
    if (
      path === DEEP_ALLOWANCE_ADMIT_PATH &&
      response.status === HttpStatus.CONFLICT &&
      answerCode(response.data) === DEEP_ALLOWANCE_RELEASED_REQUEST_CODE
    ) {
      throw new DeepAllowanceRequestReleasedError(
        String((body as { requestId?: unknown }).requestId),
      );
    }
    if (
      path === DEEP_ALLOWANCE_SETTLE_PATH &&
      response.status === HttpStatus.NOT_FOUND &&
      answerCode(response.data) === DEEP_ALLOWANCE_UNKNOWN_REQUEST_CODE
    ) {
      // Only auth-service's own "no such admission" counts. Any other 404 (a missing route on an old or
      // rolled-back auth-service) leaves the settlement owed.
      if (notFoundIsDone) {
        return response.data;
      }
      throw new DeepAllowanceUnknownRequestError('');
    }
    this.logger.warn(`research.deep allowance ${path} status=${String(response.status)}`);
    throw new DeepAllowanceUnavailableError(
      `status ${String(response.status)}`,
      DEEP_ALLOWANCE_OUTAGE_STATUSES.has(response.status),
    );
  }
}
