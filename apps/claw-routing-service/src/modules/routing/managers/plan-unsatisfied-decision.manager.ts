import { Injectable, Logger } from '@nestjs/common';

import { RoutingMode } from '../../../generated/prisma';
import type { RoutingContext, RoutingDecisionResult } from '../types/routing.types';
import {
  buildPlanRefusalDecision,
  buildPlanSubstituteDecision,
} from '../utilities/plan-unsatisfied-decision.utility';
import { CloudRouterEligibilityManager } from './cloud-router-eligibility.manager';

/**
 * What routing publishes when the plan allows neither its pick nor any of its
 * fallbacks. The heuristic, mode and capability paths name models without asking
 * the plan, so the plan may well allow other models: the first one from the same
 * eligible set AUTO uses answers instead (rule 51 items 1 and 13). When none
 * qualifies the turn is refused with the plan code.
 *
 * A local pick is never replaced by a cloud model: the content was kept on the
 * machine on purpose. Never throws, and every failure refuses.
 */
@Injectable()
export class PlanUnsatisfiedDecisionManager {
  private readonly logger = new Logger(PlanUnsatisfiedDecisionManager.name);

  constructor(private readonly eligibility: CloudRouterEligibilityManager) {}

  async resolve(
    decision: RoutingDecisionResult,
    context: RoutingContext,
  ): Promise<RoutingDecisionResult> {
    if (decision.routingMode === RoutingMode.LOCAL_ONLY || decision.privacyClass === 'local') {
      return buildPlanRefusalDecision(decision);
    }
    try {
      const eligible = await this.eligibility.resolveEligibleDeployments(context);
      return buildPlanSubstituteDecision(decision, eligible) ?? buildPlanRefusalDecision(decision);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'unknown error';
      this.logger.warn(`resolve: eligible models unavailable, refusing - ${message}`);
      return buildPlanRefusalDecision(decision);
    }
  }
}
