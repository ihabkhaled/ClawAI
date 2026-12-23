import { type HttpException, Inject, Injectable, Logger } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import {
  failureName,
  unavailableException,
} from '../../incident-guard/utilities/incident-unavailable.utility';
import { INCIDENT_METRICS } from '../../incidents/constants/incident-tokens.constants';
import { IncidentBudgetOutcome } from '../../incidents/enums/incident-decision.enum';
import { IncidentErrorCode } from '../../incidents/enums/incident-error-code.enum';
import { IncidentMetric, IncidentRefusalReason } from '../../incidents/enums/incident-metric.enum';
import type { IncidentBudgetDecision } from '../../incidents/types/incident-decision.types';
import type { IncidentMetricsPort } from '../../incidents/types/incident-ports.types';
import { incidentException } from '../../incidents/utilities/incident-error.utility';
import type { IncidentRefusalDetail } from '../types/incident-ingest.types';
import { isBudgetDecision } from '../utilities/budget-decision.utility';

/** Builds every refusal of the intake and counts it by reason. The caller of the API never learns the reason. */
@Injectable()
export class IncidentRefusalService {
  private readonly logger = new Logger(IncidentRefusalService.name);

  constructor(
    @Inject(INCIDENT_METRICS) private readonly metrics: IncidentMetricsPort,
    private readonly settings: CachedSettingsReader,
  ) {}

  refuse(
    code: IncidentErrorCode,
    reason: IncidentRefusalReason,
    detail: IncidentRefusalDetail = {},
  ): HttpException {
    this.count(reason, detail);
    return incidentException(code, detail.retryAfterSeconds);
  }

  unauthorized(reason: IncidentRefusalReason): HttpException {
    return this.refuse(IncidentErrorCode.UNAUTHORIZED, reason);
  }

  unavailable(): HttpException {
    this.count(IncidentRefusalReason.UNAVAILABLE, {});
    return unavailableException(this.settings);
  }

  /**
   * Charges a budget. An error, a timeout or a reply that is not a decision is the 503, never an allow (ADV-049 to
   * ADV-051); an exceeded budget is the 429.
   */
  async charge(what: string, work: () => Promise<IncidentBudgetDecision>): Promise<void> {
    const decision = await this.orUnavailable(what, async () => {
      const reply: unknown = await work();
      if (!isBudgetDecision(reply)) throw new TypeError('malformed budget reply');
      return reply;
    });
    this.assertAllowed(decision);
  }

  /** Lets an allowed request pass; throws the 429 or, when the budget could not be read, the 503. */
  assertAllowed(decision: IncidentBudgetDecision): void {
    if (decision.outcome === IncidentBudgetOutcome.ALLOWED) return;
    const { scope, retryAfterSeconds } = decision;
    const isExceeded = decision.outcome === IncidentBudgetOutcome.EXCEEDED;
    throw this.refuse(
      isExceeded ? IncidentErrorCode.RATE_LIMITED : IncidentErrorCode.UNAVAILABLE,
      isExceeded ? IncidentRefusalReason.BUDGET : IncidentRefusalReason.UNAVAILABLE,
      { scope, retryAfterSeconds },
    );
  }

  /** Work that asks a store or a setting. Whatever goes wrong there is a refusal, never an allow. */
  async orUnavailable<T>(what: string, work: () => T | Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (error: unknown) {
      // The name only: a database message can quote the row it was writing.
      this.logger.error(`${what} failed, refusing: ${failureName(error)}`);
      throw this.unavailable();
    }
  }

  private count(reason: IncidentRefusalReason, detail: IncidentRefusalDetail): void {
    this.metrics.increment(IncidentMetric.REFUSALS, 1, {
      reason,
      ...(detail.scope === undefined ? {} : { scope: detail.scope }),
    });
  }
}
