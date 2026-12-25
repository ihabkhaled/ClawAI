import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { CapabilityBlastRadius } from '../../../common/enums/capability-blast-radius.enum';
import { CapabilityClass } from '../../../common/enums/capability-class.enum';
import { CapabilityInvocationStatus } from '../../../common/enums/capability-invocation-status.enum';
import { CapabilityOperation } from '../../../common/enums/capability-operation.enum';
import { CapabilityReversibility } from '../../../common/enums/capability-reversibility.enum';
import { PolicyKind } from '../../../common/enums/policy-kind.enum';
import { RiskLabel } from '../../../common/enums/risk-label.enum';
import {
  HEURISTIC_BASE_SCORE,
  HEURISTIC_LONG_COMMAND_SCORE,
  HEURISTIC_LONG_COMMAND_THRESHOLD,
  HEURISTIC_MAX_SCORE,
  HEURISTIC_NEGATIVE_FLAG_SCORE,
  HEURISTIC_PRIVILEGED_WRITE_SCORE,
  HEURISTIC_SHELL_CHAIN_SCORE,
  RISK_SCORE_CRITICAL_THRESHOLD,
  RISK_SCORE_HIGH_THRESHOLD,
  RISK_SCORE_MEDIUM_THRESHOLD,
} from '../../../common/constants/policy.constants';
import {
  CAPABILITY_DUAL_WRITE_FLAG_ENV,
  DUAL_WRITE_COMMAND_PREVIEW_LENGTH,
} from '../../../common/constants/capability.constants';
import { compilePolicyPattern } from '../../../common/utilities/policy-regex.utility';
import { assertPolicyInputCheckable } from '../../../common/utilities/policy-input-limit.utility';
import {
  createPatternBudget,
  runWithinPatternBudget,
} from '../../../common/utilities/pattern-budget.utility';
import type { PatternBudget } from '../../../common/types/pattern-budget.types';
import { CapabilityDualWriteMetricsService } from './capability-dual-write-metrics.service';
import { CapabilityRiskService } from './capability-risk.service';
import { PolicyRepository } from '../repositories/policy.repository';
import type { AccessPolicy } from '../../../generated/prisma';
import type { EvaluationAccumulator, RiskAssessment } from '../types/policy.types';

@Injectable()
export class CommandRiskService implements OnModuleInit {
  private readonly logger = new Logger(CommandRiskService.name);

  constructor(
    private readonly repo: PolicyRepository,
    private readonly capabilityRiskService: CapabilityRiskService,
    private readonly metrics: CapabilityDualWriteMetricsService,
  ) {}

  onModuleInit(): void {
    if (this.dualWriteEnabled()) {
      this.logger.warn(
        `[deprecation] ${CAPABILITY_DUAL_WRITE_FLAG_ENV}=true — legacy CommandRiskService dual-writes to CapabilityRiskService for soak. Monitor GET /api/v1/agent/capability/dual-write-status; flip to false once retirementReady=true on every replica for 7 consecutive days. See docs/15-ai-context/desktop-agent-dual-write-retirement.md.`,
      );
    } else {
      this.logger.log(
        `[deprecation] ${CAPABILITY_DUAL_WRITE_FLAG_ENV}=false — legacy dual-write retired; capability framework is authoritative.`,
      );
    }
  }

  async assess(
    command: string,
    budget: PatternBudget = createPatternBudget(),
  ): Promise<RiskAssessment> {
    const policies = await this.repo.findActive();
    const commandRules = policies.filter((policy) => this.isCommandRule(policy));
    const legacyResult = this.evaluate(command, commandRules, budget);
    if (this.dualWriteEnabled()) {
      // Fire-and-forget parallel call; never block the legacy path on
      // capability service errors. Divergence is logged for soak.
      void this.compareAgainstCapabilityPath(command, legacyResult, budget);
    }
    return legacyResult;
  }

  private legacyToCapabilityStatus(legacy: RiskAssessment): CapabilityInvocationStatus {
    if (legacy.blockedByPolicy) {
      return CapabilityInvocationStatus.DENIED;
    }
    return legacy.autoApproved
      ? CapabilityInvocationStatus.AUTO_APPROVED
      : CapabilityInvocationStatus.PENDING_APPROVAL;
  }

  private dualWriteEnabled(): boolean {
    const entry = Object.entries(process.env).find(([k]) => k === CAPABILITY_DUAL_WRITE_FLAG_ENV);
    const raw = entry?.[1];
    // Default on per CLAUDE.md.
    return raw === undefined || raw === '' || raw.toLowerCase() !== 'false';
  }

  private async compareAgainstCapabilityPath(
    command: string,
    legacy: RiskAssessment,
    budget: PatternBudget,
  ): Promise<void> {
    const commandPreview = command.slice(0, DUAL_WRITE_COMMAND_PREVIEW_LENGTH);
    try {
      const capabilityResult = await this.capabilityRiskService.assess(
        {
          capabilityClass: CapabilityClass.TERMINAL,
          capabilityOperation: CapabilityOperation.SPAWN,
          targetDescriptor: { command },
          payload: {},
          blastRadius: CapabilityBlastRadius.USER_SCOPE,
          reversibility: CapabilityReversibility.IRREVERSIBLE,
          userId: 'dual-write-comparison',
          deviceId: 'dual-write-comparison',
        },
        budget,
      );
      this.metrics.recordDecision({
        commandPreview,
        legacyDecision: this.legacyToCapabilityStatus(legacy),
        capabilityDecision: capabilityResult.status,
        legacyPolicyName: legacy.matchedPolicyName ?? null,
        capabilityPolicyName: capabilityResult.matchedPolicyName ?? null,
      });
    } catch (error) {
      this.metrics.recordCapabilityPathError(
        commandPreview,
        error instanceof Error ? error.message : 'unknown',
      );
    }
  }

  /**
   * Which stored rows are terminal command rules (ADR-029): a row with no
   * capability class. A TERMINAL row counts when it has a pattern; without one it
   * has only a matcher, and an empty pattern would match every command. Rows of
   * other classes also carry an empty pattern: read here, their DENY rules once
   * rejected every command.
   */
  private isCommandRule(policy: AccessPolicy): boolean {
    const isTerminalPattern =
      String(policy.capabilityClass) === String(CapabilityClass.TERMINAL) && policy.pattern !== '';
    return policy.capabilityClass === null || isTerminalPattern;
  }

  private evaluate(
    command: string,
    policies: AccessPolicy[],
    budget: PatternBudget,
  ): RiskAssessment {
    const reasons: string[] = [];
    const baseScore = this.heuristicBaseScore(command, reasons);
    const acc: EvaluationAccumulator = {
      matchedPolicy: null,
      riskScore: baseScore,
      riskLabel: this.labelFromScore(baseScore),
      reasons,
    };
    for (const policy of policies) {
      if (!this.safeMatch(policy.pattern, command, budget)) continue;
      this.applyMatch(acc, policy);
      if ((policy.kind as PolicyKind) === PolicyKind.DENY) break;
    }
    return this.finalize(acc);
  }

  private applyMatch(acc: EvaluationAccumulator, policy: AccessPolicy): void {
    acc.reasons.push(`Policy "${policy.name}" matched (${policy.kind})`);
    // A DENY decides, whatever matched before it; otherwise the first match does.
    if (acc.matchedPolicy === null || (policy.kind as PolicyKind) === PolicyKind.DENY) {
      acc.matchedPolicy = policy;
    }
    if (policy.riskScore > acc.riskScore) acc.riskScore = policy.riskScore;
    const policyLabel = policy.riskLabel as RiskLabel;
    if (this.rankOf(policyLabel) > this.rankOf(acc.riskLabel)) {
      acc.riskLabel = policyLabel;
    }
  }

  private rankOf(label: RiskLabel): number {
    switch (label) {
      case RiskLabel.LOW:
        return 0;
      case RiskLabel.MEDIUM:
        return 1;
      case RiskLabel.HIGH:
        return 2;
      case RiskLabel.CRITICAL:
        return 3;
    }
  }

  private finalize(acc: EvaluationAccumulator): RiskAssessment {
    const matchedKind = acc.matchedPolicy === null ? null : (acc.matchedPolicy.kind as PolicyKind);
    return {
      riskScore: acc.riskScore,
      riskLabel: acc.riskLabel,
      matchedPolicyId: acc.matchedPolicy?.id ?? null,
      matchedPolicyName: acc.matchedPolicy?.name ?? null,
      matchedPolicyKind: matchedKind,
      blockedByPolicy: matchedKind === PolicyKind.DENY,
      autoApproved: matchedKind === PolicyKind.AUTO_APPROVE,
      reasons: acc.reasons,
    };
  }

  private heuristicBaseScore(command: string, reasons: string[]): number {
    let score = HEURISTIC_BASE_SCORE;
    if (/[;&]{1,2}|\|{1,2}|\$\(/.test(command)) {
      score += HEURISTIC_SHELL_CHAIN_SCORE;
      reasons.push('Command chains or subshells detected');
    }
    if (/>\s*\/(etc|boot|usr|var)/.test(command)) {
      score += HEURISTIC_PRIVILEGED_WRITE_SCORE;
      reasons.push('Write to a privileged system path detected');
    }
    if (command.length > HEURISTIC_LONG_COMMAND_THRESHOLD) {
      score += HEURISTIC_LONG_COMMAND_SCORE;
      reasons.push('Very long command string');
    }
    if (/\s--no-[\w-]+/.test(command)) {
      score += HEURISTIC_NEGATIVE_FLAG_SCORE;
      reasons.push('Negative-option flag detected');
    }
    return Math.min(score, HEURISTIC_MAX_SCORE);
  }

  private labelFromScore(score: number): RiskLabel {
    if (score >= RISK_SCORE_CRITICAL_THRESHOLD) return RiskLabel.CRITICAL;
    if (score >= RISK_SCORE_HIGH_THRESHOLD) return RiskLabel.HIGH;
    return score >= RISK_SCORE_MEDIUM_THRESHOLD ? RiskLabel.MEDIUM : RiskLabel.LOW;
  }

  private safeMatch(pattern: string, command: string, budget: PatternBudget): boolean {
    const compiled = this.compileOrNull(pattern);
    if (compiled === null) return false;
    // Not inside a try: a command that is over-long, or that a rule cannot check
    // in time, is refused, never "no match".
    assertPolicyInputCheckable(pattern, command);
    return runWithinPatternBudget(budget, () => compiled.test(command));
  }

  private compileOrNull(pattern: string): RegExp | null {
    try {
      return compilePolicyPattern(pattern);
    } catch (error) {
      this.logger.warn(
        `Invalid policy regex "${pattern}": ${error instanceof Error ? error.message : 'unknown'}`,
      );
      return null;
    }
  }
}
