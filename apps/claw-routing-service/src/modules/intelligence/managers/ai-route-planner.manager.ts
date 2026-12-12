// AIRoutePlannerManager — Phase 4 of the semantic router flagship.
// See docs/03-architecture/semantic-router-flagship-plan.md.
//
// Pairs with SemanticIntentAnalyzerManager (Phase 2): the analyzer
// extracts intent, this planner picks a model + workflow + fallback
// chain from the AVAILABLE candidate list. Validation gates run AFTER
// the model returns to catch hallucinated model names / privacy
// violations / unavailable picks. In Phase 4 the plan is stored as
// shadow output; Phase 5's FallbackExecutorManager will consume it.

import { Injectable, Logger } from '@nestjs/common';
import { CachedSettingsReader } from '@claw/shared-settings';

import { AppConfig } from '../../../app/config/app.config';
import {
  buildInterServiceAuthHeader,
  httpRequest,
  outerBraceSpan,
} from '../../../common/utilities';
import {
  AI_ROUTE_PLANNER_MAX_CANDIDATES_IN_PROMPT,
  AI_ROUTE_PLANNER_MAX_TOKENS,
  AI_ROUTE_PLANNER_MESSAGE_TRUNCATE_CHARS,
  AI_ROUTE_PLANNER_RAW_OUTPUT_MAX_CHARS,
  AI_ROUTE_PLANNER_RETRY_PROMPT,
  AI_ROUTE_PLANNER_SYSTEM_PROMPT,
} from '../constants/ai-route-planner.constants';
import { aiRoutePlanSchema } from '../schemas/ai-route-plan.schema';
import type {
  AIRoutePlan,
  AIRoutePlannerInput,
  AIRoutePlannerStatus,
  AIRoutePlanRecord,
  AIRoutePlanValidationIssue,
  OllamaGeneratePlannerResponse,
  PlannerCandidate,
} from '../types/ai-route-plan.types';
import { formatPlannerCandidateLine } from '../utilities/planner-candidate-line.utility';
import { isLocalOnlyRoutingMode } from '../../routing/utilities/local-only-routing.utility';
import { routingSettingsRegistry } from '../../tunable-settings/settings/routing.settings';

@Injectable()
export class AIRoutePlannerManager {
  private readonly logger = new Logger(AIRoutePlannerManager.name);

  constructor(private readonly settings: CachedSettingsReader) {}

  async plan(input: AIRoutePlannerInput): Promise<AIRoutePlanRecord> {
    const start = Date.now();
    const config = AppConfig.get();
    // Resolved by the caller against the connector's real inventory; the
    // configured name is the fallback, not the authority.
    const routerModel = input.routerModel ?? config.OLLAMA_ROUTER_MODEL;

    const skip = this.skipStatus(input, config.ROUTING_AI_ROUTE_PLANNER_ENABLED);
    if (skip !== null) {
      return this.buildSkipped(skip, routerModel, start);
    }

    this.logger.debug(
      `plan: starting thread=${input.threadId} candidates=${String(input.candidates.length)} mode=${input.routingMode}`,
    );

    const userPrompt = this.buildUserPrompt(input);
    let lastRaw = '';
    let attempts = 0;
    // Read once per plan, at the moment of use: a change applies to the next turn, never mid-turn.
    const maxAttempts = this.settings.get(routingSettingsRegistry.settings.plannerMaxAttempts);

    while (attempts < maxAttempts) {
      attempts += 1;
      const isRetry = attempts > 1;
      const fullPrompt = isRetry
        ? `${AI_ROUTE_PLANNER_SYSTEM_PROMPT}\n\n${AI_ROUTE_PLANNER_RETRY_PROMPT}\n\n${userPrompt}\n\nPrevious malformed/invalid output:\n${lastRaw.slice(0, 500)}`
        : `${AI_ROUTE_PLANNER_SYSTEM_PROMPT}\n\n${userPrompt}`;

      const callResult = await this.callOllama(fullPrompt, routerModel);
      if (callResult.status !== 'SUCCESS' || callResult.raw === null) {
        return this.buildFailure(
          callResult.status,
          routerModel,
          attempts,
          start,
          callResult.failureReason,
          lastRaw,
          [],
        );
      }

      lastRaw = callResult.raw;
      const parsed = this.parseAndValidateJson(callResult.raw);
      if (!parsed) {
        continue; // retry with stricter prompt
      }

      // Post-parse safety gates (§7.4 of the flagship prompt).
      const validationIssues = this.runValidationGates(parsed, input);
      if (validationIssues.length === 0) {
        this.logger.log(
          `plan: success thread=${input.threadId} attempts=${String(attempts)} provider=${parsed.selectedProvider} model=${parsed.selectedModel} workflow=${parsed.selectedWorkflow} confidence=${String(parsed.confidence)}`,
        );
        return {
          status: 'SUCCESS',
          plan: parsed,
          validationIssues: [],
          routerModel: routerModel,
          attempts,
          durationMs: Date.now() - start,
        };
      }

      this.logger.warn(
        `plan: validation failed thread=${input.threadId} attempts=${String(attempts)} issues=${validationIssues.map((i) => i.code).join(',')}`,
      );

      if (attempts < maxAttempts) {
        continue; // retry once more with stricter prompt
      }

      return this.buildFailure(
        'VALIDATION_FAILED',
        routerModel,
        attempts,
        start,
        `Validation failed: ${validationIssues.map((i) => i.code).join(', ')}`,
        lastRaw,
        validationIssues,
      );
    }

    return this.buildFailure(
      'INVALID_JSON_AFTER_RETRY',
      routerModel,
      attempts,
      start,
      'Parsed JSON did not match AIRoutePlan schema after retry',
      lastRaw,
      [],
    );
  }

  private buildUserPrompt(input: AIRoutePlannerInput): string {
    const lines: string[] = [];
    lines.push(
      `Current user message:\n"""${input.message.slice(0, AI_ROUTE_PLANNER_MESSAGE_TRUNCATE_CHARS)}"""`,
    );
    lines.push(`Routing mode: ${input.routingMode}`);

    if (input.activePolicyName) {
      lines.push(`Active policy: ${input.activePolicyName}`);
    }
    if (input.budgetClass) {
      lines.push(`Budget class: ${input.budgetClass}`);
    }

    if (input.semanticIntent) {
      // We don't dump the whole analysis — just the parts that drive
      // routing decisions. The full object lives on the row already.
      const si = input.semanticIntent;
      lines.push(
        `Semantic intent:\n  - primaryIntent: ${si.primaryIntent}\n  - taskType: ${si.taskType}\n  - domainTags: ${si.domainTags.join(', ') || '(none)'}\n  - modalityNeeds: ${si.modalityNeeds.join(', ')}\n  - expectedOutputType: ${si.expectedOutputType}\n  - privacyClass: ${si.privacyClass}\n  - riskLevel: ${si.riskLevel}\n  - confidence: ${si.confidence.toFixed(2)}\n  - requiresSearch: ${si.requiresSearch}\n  - requiresExtraction: ${si.requiresExtraction}\n  - requiresJudge: ${si.requiresJudge}\n  - requiresCompare: ${si.requiresCompare}`,
      );
    }

    if (input.providerHealth) {
      const downProviders = Object.entries(input.providerHealth)
        .filter(([, healthy]) => !healthy)
        .map(([provider]) => provider);
      if (downProviders.length > 0) {
        lines.push(`Providers currently DOWN: ${downProviders.join(', ')}`);
      }
    }

    const candidates = input.candidates
      .filter((c) => c.isAvailable && c.isExecutionModel && !c.isRouterOnly)
      .slice(0, AI_ROUTE_PLANNER_MAX_CANDIDATES_IN_PROMPT);

    if (candidates.length === 0) {
      lines.push('Available candidates: (none — no execution models are reachable)');
    } else {
      const candLines = candidates.map((c) => formatPlannerCandidateLine(c));
      lines.push(`Available candidates (pick from this list only):\n${candLines.join('\n')}`);
    }

    return lines.join('\n\n');
  }

  // Returns null on any failure so the outer retry loop can drive. The span is
  // found by index (`outerBraceSpan`), not a greedy regex that was quadratic on a
  // reply of many "{" and no "}".
  private parseAndValidateJson(raw: string): AIRoutePlan | null {
    try {
      const jsonText = outerBraceSpan(raw);
      if (jsonText === null) {
        this.logger.debug('parseAndValidateJson: no JSON object in model output');
        return null;
      }
      const candidate = JSON.parse(jsonText) as unknown;
      const result = aiRoutePlanSchema.safeParse(candidate);
      if (!result.success) {
        this.logger.debug(
          `parseAndValidateJson: zod failed with ${String(result.error.issues.length)} issues`,
        );
        return null;
      }
      return result.data as AIRoutePlan;
    } catch {
      this.logger.debug('parseAndValidateJson: JSON.parse threw');
      return null;
    }
  }

  // Hard rules from §7.4 — every issue here is a non-negotiable that the
  // model is not allowed to violate. On any issue the planner retries
  // once with a stricter prompt; on second failure the record gets
  // VALIDATION_FAILED status.
  private runValidationGates(
    plan: AIRoutePlan,
    input: AIRoutePlannerInput,
  ): AIRoutePlanValidationIssue[] {
    const issues: AIRoutePlanValidationIssue[] = [];
    const candidateByKey = new Map<string, PlannerCandidate>();
    for (const c of input.candidates) {
      candidateByKey.set(`${c.provider}::${c.model}`, c);
    }

    const primary = candidateByKey.get(`${plan.selectedProvider}::${plan.selectedModel}`);
    if (!primary) {
      issues.push({
        code: 'PRIMARY_NOT_IN_CANDIDATES',
        message: `Selected ${plan.selectedProvider}/${plan.selectedModel} is not in the candidate list`,
        candidate: { provider: plan.selectedProvider, model: plan.selectedModel },
      });
    } else {
      if (!primary.isAvailable) {
        issues.push({
          code: 'PRIMARY_NOT_AVAILABLE',
          message: `Selected ${plan.selectedProvider}/${plan.selectedModel} is unavailable`,
          candidate: { provider: plan.selectedProvider, model: plan.selectedModel },
        });
      }
      if (primary.isRouterOnly) {
        issues.push({
          code: 'PRIMARY_IS_ROUTER_ONLY',
          message: `Selected ${plan.selectedProvider}/${plan.selectedModel} is router-only`,
          candidate: { provider: plan.selectedProvider, model: plan.selectedModel },
        });
      }
      if (!primary.isExecutionModel) {
        issues.push({
          code: 'PRIMARY_NOT_EXECUTION',
          message: `Selected ${plan.selectedProvider}/${plan.selectedModel} is not an execution model`,
          candidate: { provider: plan.selectedProvider, model: plan.selectedModel },
        });
      }
      if (
        input.semanticIntent?.privacyClass === 'local' &&
        primary.privacyClass &&
        primary.privacyClass !== 'local'
      ) {
        issues.push({
          code: 'PRIVACY_VIOLATION',
          message: `Intent requires local privacy but selected ${plan.selectedProvider}/${plan.selectedModel} is ${primary.privacyClass}`,
          candidate: { provider: plan.selectedProvider, model: plan.selectedModel },
        });
      }
    }

    for (const fb of plan.fallbackChain) {
      const c = candidateByKey.get(`${fb.provider}::${fb.model}`);
      if (!c) {
        issues.push({
          code: 'FALLBACK_NOT_IN_CANDIDATES',
          message: `Fallback ${fb.provider}/${fb.model} is not in the candidate list`,
          candidate: { provider: fb.provider, model: fb.model },
        });
      }
    }

    return issues;
  }

  private async callOllama(
    prompt: string,
    routerModel: string,
  ): Promise<{ status: AIRoutePlannerStatus; raw: string | null; failureReason?: string }> {
    const config = AppConfig.get();
    try {
      const response = await httpRequest<OllamaGeneratePlannerResponse>({
        url: `${config.OLLAMA_SERVICE_URL}/api/v1/ollama/generate`,
        method: 'POST',
        headers: { Authorization: buildInterServiceAuthHeader() },
        body: {
          model: routerModel,
          prompt,
          stream: false,
          think: false,
          keepAlive: config.OLLAMA_KEEP_ALIVE,
          options: { temperature: 0, num_predict: AI_ROUTE_PLANNER_MAX_TOKENS },
        },
        timeoutMs: this.settings.get(routingSettingsRegistry.settings.plannerTimeoutMs),
      });
      if (!response.ok) {
        return {
          status: 'OLLAMA_ERROR',
          raw: null,
          failureReason: `Ollama returned status ${String(response.status)}`,
        };
      }
      return { status: 'SUCCESS', raw: response.data.response };
    } catch (error) {
      const reason = (error as Error).message;
      const isTimeout = /timeout|abort/i.test(reason);
      return {
        status: isTimeout ? 'OLLAMA_TIMEOUT' : 'OLLAMA_ERROR',
        raw: null,
        failureReason: reason,
      };
    }
  }

  /** Why this turn is not planned, or null to plan it. */
  private skipStatus(input: AIRoutePlannerInput, enabled: boolean): AIRoutePlannerStatus | null {
    // Local-only modes: the prompt is not handed to the router model, which may be hosted.
    if (isLocalOnlyRoutingMode(input.routingMode)) return 'SKIPPED_NO_ANALYSIS';
    if (!enabled) return 'SKIPPED_FLAG_DISABLED';
    // The planner needs the analyzer's intent; without it it would be "pick any model".
    return input.semanticIntent ? null : 'SKIPPED_NO_ANALYSIS';
  }

  private buildSkipped(
    status: AIRoutePlannerStatus,
    routerModel: string,
    start: number,
  ): AIRoutePlanRecord {
    return {
      status,
      plan: null,
      validationIssues: [],
      routerModel,
      attempts: 0,
      durationMs: Date.now() - start,
    };
  }

  private buildFailure(
    status: AIRoutePlannerStatus,
    routerModel: string,
    attempts: number,
    start: number,
    failureReason: string | undefined,
    lastRaw: string,
    validationIssues: AIRoutePlanValidationIssue[],
  ): AIRoutePlanRecord {
    return {
      status,
      plan: null,
      validationIssues,
      rawOutputExcerpt:
        lastRaw.length > 0 ? lastRaw.slice(0, AI_ROUTE_PLANNER_RAW_OUTPUT_MAX_CHARS) : undefined,
      routerModel,
      attempts,
      durationMs: Date.now() - start,
      failureReason,
    };
  }
}
