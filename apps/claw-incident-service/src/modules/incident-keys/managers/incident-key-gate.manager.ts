import { type HttpException, Inject, Injectable, Logger } from '@nestjs/common';
import { resolveClientAddress } from '@claw/shared-auth';
import { CachedSettingsReader } from '@claw/shared-settings';

import { INCIDENT_UNKNOWN_ADDRESS } from '../../incident-guard/constants/incident-guard.constants';
import { unavailableException } from '../../incident-guard/utilities/incident-unavailable.utility';
import {
  INCIDENT_BUDGETS,
  INCIDENT_CONFIG,
  INCIDENT_METRICS,
  INCIDENT_NONCES,
} from '../../incidents/constants/incident-tokens.constants';
import { IncidentConfigKey } from '../../incidents/enums/incident-config-key.enum';
import {
  IncidentBudgetOutcome,
  IncidentChallengeOutcome,
} from '../../incidents/enums/incident-decision.enum';
import { IncidentErrorCode } from '../../incidents/enums/incident-error-code.enum';
import { IncidentMetric, IncidentRefusalReason } from '../../incidents/enums/incident-metric.enum';
import type { IncidentChallengeView } from '../../incidents/types/incident-key.types';
import type {
  IncidentBudgetPort,
  IncidentConfigPort,
  IncidentMetricsPort,
  IncidentNoncePort,
} from '../../incidents/types/incident-ports.types';
import { incidentException } from '../../incidents/utilities/incident-error.utility';
import type { IncidentRequestOrigin } from '../types/incident-keys.types';

/** What stands in front of every new key: the switch, the enrolment, the budget and the single-use challenge. */
@Injectable()
export class IncidentKeyGateManager {
  private readonly logger = new Logger(IncidentKeyGateManager.name);

  constructor(
    @Inject(INCIDENT_CONFIG) private readonly config: IncidentConfigPort,
    @Inject(INCIDENT_BUDGETS) private readonly budgets: IncidentBudgetPort,
    @Inject(INCIDENT_NONCES) private readonly nonces: IncidentNoncePort,
    @Inject(INCIDENT_METRICS) private readonly metrics: IncidentMetricsPort,
    private readonly settings: CachedSettingsReader,
  ) {}

  async issueChallenge(userId: string): Promise<IncidentChallengeView> {
    await this.assertEnabled(userId);
    const issued = await this.nonces.issueChallenge(userId);
    if (issued === null) throw this.unavailable();
    return { challenge: issued.challenge, expiresAt: issued.expiresAt.toISOString() };
  }

  /**
   * Passes only a caller who may register now and holds a live challenge. The challenge is gone afterwards, whatever
   * happens next, so it can never be tried twice.
   */
  async admit(userId: string, challenge: string, origin: IncidentRequestOrigin): Promise<void> {
    await this.assertEnabled(userId);
    await this.charge(userId, origin);
    const outcome = await this.nonces.consumeChallenge(userId, challenge);
    if (outcome === IncidentChallengeOutcome.UNAVAILABLE) throw this.unavailable();
    if (outcome !== IncidentChallengeOutcome.CONSUMED) {
      throw this.unauthorized(IncidentRefusalReason.CHALLENGE);
    }
  }

  /** The one 401. The reason goes to a counter, never to the caller. */
  unauthorized(reason: IncidentRefusalReason): HttpException {
    return this.refusal(IncidentErrorCode.UNAUTHORIZED, reason);
  }

  private async assertEnabled(userId: string): Promise<void> {
    if (!(await this.config.isOn(IncidentConfigKey.KEY_REGISTRATION))) {
      throw this.refusal(IncidentErrorCode.DISABLED, IncidentRefusalReason.DISABLED);
    }
    if (!(await this.config.isEnrolled(userId))) {
      throw this.refusal(IncidentErrorCode.DISABLED, IncidentRefusalReason.NOT_ENROLLED);
    }
  }

  private async charge(userId: string, origin: IncidentRequestOrigin): Promise<void> {
    const client = await resolveClientAddress(origin.headers, origin.socket.remoteAddress);
    const decision = await this.budgets.consumeRegistration({
      userId,
      address: client?.address ?? INCIDENT_UNKNOWN_ADDRESS,
    });
    if (decision.outcome === IncidentBudgetOutcome.ALLOWED) return;
    const exceeded = decision.outcome === IncidentBudgetOutcome.EXCEEDED;
    this.metrics.increment(IncidentMetric.REFUSALS, 1, {
      reason: exceeded ? IncidentRefusalReason.BUDGET : IncidentRefusalReason.UNAVAILABLE,
      scope: decision.scope,
    });
    throw incidentException(
      exceeded ? IncidentErrorCode.RATE_LIMITED : IncidentErrorCode.UNAVAILABLE,
      decision.retryAfterSeconds,
    );
  }

  private unavailable(): HttpException {
    this.logger.error('incident challenge unavailable, refusing');
    this.metrics.increment(IncidentMetric.REFUSALS, 1, {
      reason: IncidentRefusalReason.UNAVAILABLE,
    });
    return unavailableException(this.settings);
  }

  private refusal(code: IncidentErrorCode, reason: IncidentRefusalReason): HttpException {
    this.logger.warn(`incident key request refused reason=${reason}`);
    this.metrics.increment(IncidentMetric.REFUSALS, 1, { reason });
    return incidentException(code);
  }
}
