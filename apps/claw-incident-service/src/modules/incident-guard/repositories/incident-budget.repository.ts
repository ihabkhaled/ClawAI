import { Injectable, Logger } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { RedisService } from '../../../infrastructure/redis/redis.service';
import {
  IncidentBudgetOutcome,
  IncidentBudgetScope,
} from '../../incidents/enums/incident-decision.enum';
import type {
  IncidentBudgetDecision,
  IncidentEventBudgetInput,
  IncidentLookupBudgetInput,
  IncidentRegistrationBudgetInput,
  IncidentRequestBudgetInput,
} from '../../incidents/types/incident-decision.types';
import type { IncidentBudgetPort } from '../../incidents/types/incident-ports.types';
import { incidentSettingsRegistry } from '../../tunable-settings/settings/incident.settings';
import { INCIDENT_BUDGET_SCRIPT } from '../constants/incident-guard.constants';
import type { IncidentBudgetReply, IncidentBudgetRule } from '../types/incident-guard.types';
import {
  budgetArguments,
  budgetKey,
  buildEventRules,
  buildLookupRules,
  buildRegistrationRules,
  buildRequestRules,
  parseBudgetReply,
} from '../utilities/incident-budget.utility';
import { jitteredRetryAfter } from '../utilities/incident-retry-after.utility';
import { failureName } from '../utilities/incident-unavailable.utility';
import { withDeadline } from '../utilities/with-deadline.utility';

/**
 * The intake budgets. **Fails CLOSED**: a Redis error, a reply slower than `incident.limiterTimeoutMs`, a reply of the
 * wrong shape or limits that were never readable all answer UNAVAILABLE, and the caller refuses with 503. Never throws.
 */
@Injectable()
export class IncidentBudgetRepository implements IncidentBudgetPort {
  private readonly logger = new Logger(IncidentBudgetRepository.name);

  constructor(
    private readonly redis: RedisService,
    private readonly settings: CachedSettingsReader,
  ) {}

  consumeLookup(input: IncidentLookupBudgetInput): Promise<IncidentBudgetDecision> {
    return this.consume(IncidentBudgetScope.LOOKUP_ACCOUNT, () =>
      buildLookupRules(input, this.settings),
    );
  }

  consumeRequest(input: IncidentRequestBudgetInput): Promise<IncidentBudgetDecision> {
    return this.consume(IncidentBudgetScope.GLOBAL, () => buildRequestRules(input, this.settings));
  }

  consumeEvents(input: IncidentEventBudgetInput): Promise<IncidentBudgetDecision> {
    return this.consume(IncidentBudgetScope.GLOBAL_EVENTS_DAY, () =>
      buildEventRules(input, this.settings),
    );
  }

  consumeRegistration(input: IncidentRegistrationBudgetInput): Promise<IncidentBudgetDecision> {
    return this.consume(IncidentBudgetScope.REGISTRATION, () =>
      buildRegistrationRules(input, this.settings),
    );
  }

  /** `scope` is what an UNAVAILABLE answer names, since no single counter refused. */
  private async consume(
    scope: IncidentBudgetScope,
    build: () => IncidentBudgetRule[],
  ): Promise<IncidentBudgetDecision> {
    try {
      const rules = build();
      const reply = await this.charge(rules);
      if (reply !== null) return this.decide(rules, reply, scope);
      this.logger.error(`incident budget ${scope}: malformed reply, refusing`);
    } catch (error: unknown) {
      // Never the subject or the key: they come from an address and an account.
      this.logger.error(`incident budget ${scope} unavailable, refusing: ${failureName(error)}`);
    }
    return {
      outcome: IncidentBudgetOutcome.UNAVAILABLE,
      retryAfterSeconds: this.retryAfter(Number.MAX_SAFE_INTEGER),
      scope,
    };
  }

  private async charge(rules: readonly IncidentBudgetRule[]): Promise<IncidentBudgetReply | null> {
    const reply = await withDeadline<unknown>(
      () =>
        this.redis.evalScript(
          INCIDENT_BUDGET_SCRIPT,
          rules.map((rule) => budgetKey(rule)),
          budgetArguments(rules),
        ),
      this.settings.get(incidentSettingsRegistry.settings.limiterTimeoutMs),
    );
    return parseBudgetReply(reply, rules.length);
  }

  private decide(
    rules: readonly IncidentBudgetRule[],
    reply: IncidentBudgetReply,
    fallback: IncidentBudgetScope,
  ): IncidentBudgetDecision {
    if (reply.refusedIndex === 0) return { outcome: IncidentBudgetOutcome.ALLOWED };
    const scope = rules[reply.refusedIndex - 1]?.scope ?? fallback;
    this.logger.warn(`incident budget reached scope=${scope}`);
    return {
      outcome: IncidentBudgetOutcome.EXCEEDED,
      retryAfterSeconds: this.retryAfter(reply.ttlSeconds),
      scope,
    };
  }

  private retryAfter(seconds: number): number {
    return jitteredRetryAfter(
      seconds,
      this.settings.get(incidentSettingsRegistry.settings.retryAfterMaxSeconds),
    );
  }
}
