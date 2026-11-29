import { Injectable, Logger } from '@nestjs/common';

import {
  CAPABILITY_PII_PATTERNS,
  CAPABILITY_SECRET_PATTERNS,
} from '../../../common/constants/capability-content-patterns.constants';
import {
  RISK_LABEL_THRESHOLDS,
  RISK_NEW_DEVICE_AGE_DAYS_THRESHOLD,
  RISK_NEW_USER_THIS_CLASS_COUNT_THRESHOLD,
  RISK_WEIGHT_BLAST_SYSTEM,
  RISK_WEIGHT_BLAST_USER_OR_EXTERNAL,
  RISK_WEIGHT_NEW_DEVICE,
  RISK_WEIGHT_NEW_USER_THIS_CLASS,
  RISK_WEIGHT_PER_PII_PATTERN,
  RISK_WEIGHT_PER_SECRET_PATTERN,
  RISK_WEIGHT_REVERSIBILITY_COMPENSATABLE,
  RISK_WEIGHT_REVERSIBILITY_IRREVERSIBLE,
} from '../../../common/constants/capability.constants';
import { CapabilityBlastRadius } from '../../../common/enums/capability-blast-radius.enum';
import { CapabilityInvocationStatus } from '../../../common/enums/capability-invocation-status.enum';
import { CapabilityReversibility } from '../../../common/enums/capability-reversibility.enum';
import { PolicyKind } from '../../../common/enums/policy-kind.enum';
import { RiskLabel } from '../../../common/enums/risk-label.enum';
import { matchesCapabilityTarget } from '../../../common/utilities/policy-target-matcher.utility';
import { createPatternBudget } from '../../../common/utilities/pattern-budget.utility';
import type { PatternBudget } from '../../../common/types/pattern-budget.types';
import { PolicyRepository } from '../repositories/policy.repository';
import type { AccessPolicy } from '../../../generated/prisma';
import type { TextPattern } from '../../../common/types/text-pattern.types';
import type { RiskAssessmentInput, RiskAssessmentResult } from '../types/capability.types';

/**
 * Stream 10 — generalised risk + policy engine for ALL capability
 * classes. Mirrors `CommandRiskService` for back-compat: when invoked
 * with capabilityClass=TERMINAL the heuristics + policy match produce
 * the same outputs as the legacy service for the same fixture set.
 *
 * Method ceiling: 50 lines per public method, 80 lines per private
 * helper (per agent-service CLAUDE.md).
 */
@Injectable()
export class CapabilityRiskService {
  private readonly logger = new Logger(CapabilityRiskService.name);

  constructor(private readonly policyRepo: PolicyRepository) {}

  async assess(
    input: RiskAssessmentInput,
    budget: PatternBudget = createPatternBudget(),
  ): Promise<RiskAssessmentResult> {
    const orgIds = input.orgIds ?? [];
    const policies = await this.policyRepo.findActiveForCapabilityClass(
      input.capabilityClass,
      orgIds,
    );
    return this.evaluate(input, policies, budget);
  }

  private evaluate(
    input: RiskAssessmentInput,
    policies: AccessPolicy[],
    budget: PatternBudget,
  ): RiskAssessmentResult {
    const reasons: string[] = [];
    const baseScore = this.computeHeuristicRiskScore(input, reasons);
    const matched = this.matchFirstPolicy(input, policies, reasons, budget);
    const finalScore = this.combineScore(baseScore, matched);
    const finalLabel = this.labelFromScore(finalScore);
    const status = this.decideStatus(matched, finalScore);
    return {
      riskScore: finalScore,
      riskLabel: finalLabel,
      matchedPolicyId: matched?.id ?? null,
      matchedPolicyName: matched?.name ?? null,
      status,
      reasons,
    };
  }

  /**
   * Heuristic 0–100 — per-capability adjustments using blast radius,
   * reversibility, secret/PII detection on stringified payload, and
   * device/user familiarity.
   */
  private computeHeuristicRiskScore(input: RiskAssessmentInput, reasons: string[]): number {
    let score = 5; // base
    score += this.scoreBlastRadius(input.blastRadius, reasons);
    score += this.scoreReversibility(input.reversibility, reasons);
    score += this.scoreContentPatterns(input, reasons);
    score += this.scoreFamiliarity(input, reasons);
    return Math.min(score, 100);
  }

  private scoreBlastRadius(blast: CapabilityBlastRadius, reasons: string[]): number {
    if (blast === CapabilityBlastRadius.SYSTEM_SCOPE) {
      reasons.push('blast=SYSTEM_SCOPE');
      return RISK_WEIGHT_BLAST_SYSTEM;
    }
    if (blast === CapabilityBlastRadius.USER_SCOPE || blast === CapabilityBlastRadius.EXTERNAL) {
      reasons.push(`blast=${blast}`);
      return RISK_WEIGHT_BLAST_USER_OR_EXTERNAL;
    }
    return 0;
  }

  private scoreReversibility(rev: CapabilityReversibility, reasons: string[]): number {
    if (rev === CapabilityReversibility.IRREVERSIBLE) {
      reasons.push('reversibility=IRREVERSIBLE');
      return RISK_WEIGHT_REVERSIBILITY_IRREVERSIBLE;
    }
    if (rev === CapabilityReversibility.COMPENSATABLE) {
      reasons.push('reversibility=COMPENSATABLE');
      return RISK_WEIGHT_REVERSIBILITY_COMPENSATABLE;
    }
    return 0;
  }

  private scoreContentPatterns(input: RiskAssessmentInput, reasons: string[]): number {
    const haystack = `${JSON.stringify(input.targetDescriptor)}${JSON.stringify(input.payload)}`;
    return (
      this.scanPatterns(
        haystack,
        CAPABILITY_SECRET_PATTERNS,
        RISK_WEIGHT_PER_SECRET_PATTERN,
        reasons,
        'secret_pattern',
      ) +
      this.scanPatterns(
        haystack,
        CAPABILITY_PII_PATTERNS,
        RISK_WEIGHT_PER_PII_PATTERN,
        reasons,
        'pii_pattern',
      )
    );
  }

  private scoreFamiliarity(input: RiskAssessmentInput, reasons: string[]): number {
    let extra = 0;
    if (
      input.deviceAgeDays !== undefined &&
      input.deviceAgeDays < RISK_NEW_DEVICE_AGE_DAYS_THRESHOLD
    ) {
      extra += RISK_WEIGHT_NEW_DEVICE;
      reasons.push('device<7d');
    }
    if (
      input.userInvocationsThisClassCount !== undefined &&
      input.userInvocationsThisClassCount < RISK_NEW_USER_THIS_CLASS_COUNT_THRESHOLD
    ) {
      extra += RISK_WEIGHT_NEW_USER_THIS_CLASS;
      reasons.push('user_new_to_class');
    }
    return extra;
  }

  private scanPatterns(
    haystack: string,
    patterns: ReadonlyArray<TextPattern>,
    weight: number,
    reasons: string[],
    label: string,
  ): number {
    let extra = 0;
    for (const re of patterns) {
      if (re.test(haystack)) {
        extra += weight;
        reasons.push(label);
      }
    }
    return extra;
  }

  /**
   * Walks active policies in priority desc.
   *
   * Precedence: DENY (short-circuits) → AUTO_APPROVE (preferred over
   * ALLOW because it's the stricter, more specific signal — only fires
   * for subsets the operator pre-approved) → ALLOW (informational; falls
   * through to PENDING_APPROVAL with the policy's risk score).
   */
  private matchFirstPolicy(
    input: RiskAssessmentInput,
    policies: AccessPolicy[],
    reasons: string[],
    budget: PatternBudget,
  ): AccessPolicy | null {
    let firstAutoApprove: AccessPolicy | null = null;
    let firstAllow: AccessPolicy | null = null;
    for (const policy of policies) {
      if (!this.targetMatches(policy, input, budget)) {
        continue;
      }
      reasons.push(`policy:${policy.name}:${policy.kind}`);
      if (policy.kind === PolicyKind.DENY) {
        return policy;
      }
      if (policy.kind === PolicyKind.AUTO_APPROVE && firstAutoApprove === null) {
        firstAutoApprove = policy;
      } else if (policy.kind === PolicyKind.ALLOW && firstAllow === null) {
        firstAllow = policy;
      }
    }
    return firstAutoApprove ?? firstAllow;
  }

  private targetMatches(
    policy: AccessPolicy,
    input: RiskAssessmentInput,
    budget: PatternBudget,
  ): boolean {
    // capabilityClass must match (or null = legacy/global)
    if (
      policy.capabilityClass !== null &&
      String(policy.capabilityClass) !== String(input.capabilityClass)
    ) {
      return false;
    }
    // capabilityOperation must match if set
    if (
      policy.capabilityOperation !== null &&
      String(policy.capabilityOperation) !== String(input.capabilityOperation)
    ) {
      return false;
    }
    // structured target matcher (per-class json)
    if (policy.targetMatcherJson !== null && policy.targetMatcherJson !== undefined) {
      const matcher = policy.targetMatcherJson as Record<string, unknown>;
      if (!matchesCapabilityTarget(matcher, input, budget)) {
        return false;
      }
    }
    return true;
  }

  private combineScore(baseScore: number, matched: AccessPolicy | null): number {
    return matched === null ? baseScore : Math.max(baseScore, matched.riskScore);
  }

  private labelFromScore(score: number): RiskLabel {
    if (score <= RISK_LABEL_THRESHOLDS.LOW_MAX) return RiskLabel.LOW;
    if (score <= RISK_LABEL_THRESHOLDS.MEDIUM_MAX) return RiskLabel.MEDIUM;
    if (score <= RISK_LABEL_THRESHOLDS.HIGH_MAX) return RiskLabel.HIGH;
    return RiskLabel.CRITICAL;
  }

  private decideStatus(matched: AccessPolicy | null, score: number): CapabilityInvocationStatus {
    if (matched === null) {
      return CapabilityInvocationStatus.PENDING_APPROVAL;
    }
    if (matched.kind === PolicyKind.DENY) {
      return CapabilityInvocationStatus.DENIED;
    }
    if (matched.kind === PolicyKind.AUTO_APPROVE) {
      const cap = matched.autoApproveMaxRiskScore;
      if (cap !== null && cap !== undefined && score > cap) {
        this.logger.debug(
          `Auto-approve policy "${matched.name}" matched but riskScore=${String(score)} > cap=${String(cap)}; downgrading to PENDING_APPROVAL`,
        );
        return CapabilityInvocationStatus.PENDING_APPROVAL;
      }
      return CapabilityInvocationStatus.AUTO_APPROVED;
    }
    return CapabilityInvocationStatus.PENDING_APPROVAL;
  }
}
