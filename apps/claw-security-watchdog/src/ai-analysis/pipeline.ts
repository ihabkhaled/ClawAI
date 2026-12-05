import { randomUUID } from 'node:crypto';
import { onWatchdogEvent, type WatchdogEvent } from '../shared/event-bus';
import { logger } from '../shared/logger';
import type { WatchdogFindingsRepository } from './findings-repository';
import type { ModelCaller } from './model-caller';
import { buildAnalysisPrompt } from './prompt';
import { ROLE_EXECUTION_ORDER, type WatchdogModelRoleConfigRepository } from './role-config';
import { meetsSeverityThreshold } from './severity';
import type {
  AiAnalysisFinding,
  ModelAttemptResult,
  RoleExecutionResult,
  WatchdogModelRoleConfig,
  WatchdogVerdict,
} from './types';
import { parseWatchdogVerdict } from './verdict-schema';

export interface AiAnalysisPipelineDependencies {
  modelCaller: ModelCaller;
  roleConfigRepository: WatchdogModelRoleConfigRepository;
  findingsRepository: WatchdogFindingsRepository;
}

function orderEnabledConfigs(
  configs: readonly WatchdogModelRoleConfig[],
): WatchdogModelRoleConfig[] {
  const byRole = new Map(configs.map((config) => [config.role, config]));
  const ordered: WatchdogModelRoleConfig[] = [];
  for (const role of ROLE_EXECUTION_ORDER) {
    const config = byRole.get(role);
    if (config !== undefined && config.enabled !== false) {
      ordered.push(config);
    }
  }
  return ordered;
}

/**
 * Always-on, event-driven AI analysis pipeline. Subscribes to every `WatchdogEvent` with severity
 * `'suspicious'` or `'confirmed-threat'`, runs it through the configured model roles in a fixed
 * order (`triage` -> `deep-analysis` -> `false-positive-check` -> `impact-assessment` ->
 * `remediation-advice`, skipping any role that is not configured or disabled), and writes exactly
 * one {@link AiAnalysisFinding} per analyzed event. Never a cron job: `start()` wires a listener
 * onto the shared in-memory event bus (`shared/event-bus.ts`'s `onWatchdogEvent`) and reacts the
 * instant a watcher emits.
 *
 * Resilience is the whole point of this class, not an afterthought: a role whose primary AND
 * every fallback model fails is never skipped or silently dropped — the entire event is answered
 * with a fail-safe finding (`recommendedAction: 'alert'`, confidence 0) so a human is notified
 * instead of nothing happening. See {@link AiAnalysisPipeline.buildFailSafeFinding}.
 */
export class AiAnalysisPipeline {
  private unsubscribe: (() => void) | null = null;

  constructor(private readonly deps: AiAnalysisPipelineDependencies) {}

  /** Subscribes to the event bus. Idempotent: calling twice without `stop()` first is a no-op. */
  start(): void {
    if (this.unsubscribe !== null) return;
    this.unsubscribe = onWatchdogEvent((event: WatchdogEvent): void => {
      this.handleEvent(event).catch((error: unknown): void => {
        logger.error(
          { err: error, eventId: event.id },
          'ai-analysis pipeline failed to handle event',
        );
      });
    });
  }

  /** Unsubscribes from the event bus. Safe to call even if `start()` was never called. */
  stop(): void {
    if (this.unsubscribe !== null) {
      this.unsubscribe();
      this.unsubscribe = null;
    }
  }

  /**
   * Analyzes one event end to end and persists the resulting finding. Exposed directly (not only
   * reachable through the event-bus subscription) so callers and tests can await a single
   * event's outcome instead of racing the bus's listener dispatch. Returns `null` without calling
   * any model when `event.severity` does not meet the `'suspicious'` threshold.
   */
  async handleEvent(event: WatchdogEvent): Promise<AiAnalysisFinding | null> {
    if (!meetsSeverityThreshold(event.severity)) return null;

    const configuredRoles = await this.deps.roleConfigRepository.getRoleConfigs();
    const orderedEnabledConfigs = orderEnabledConfigs(configuredRoles);

    const roleResults: RoleExecutionResult[] = [];
    for (const config of orderedEnabledConfigs) {
      const result = await this.runRole(config, event, roleResults);
      roleResults.push(result);
    }

    const anyRoleFailed =
      orderedEnabledConfigs.length === 0 || roleResults.some((result) => result.failed);
    const finding = anyRoleFailed
      ? this.buildFailSafeFinding(event, roleResults)
      : this.buildFinding(event, roleResults);

    await this.deps.findingsRepository.insert(finding);
    return finding;
  }

  /**
   * Tries `config.primary`, then each of `config.fallbacks` in order, stopping at the first model
   * that returns a response `verdict-schema.ts` can parse into a valid {@link WatchdogVerdict}. A
   * model that throws, or returns output that fails to parse/validate, counts as a failed
   * attempt and the chain moves to the next model. If every model fails, returns a result with
   * `failed: true` and `verdict: null` — never throws.
   */
  private async runRole(
    config: WatchdogModelRoleConfig,
    event: WatchdogEvent,
    priorRoleResults: readonly RoleExecutionResult[],
  ): Promise<RoleExecutionResult> {
    const prompt = buildAnalysisPrompt(config.role, event, priorRoleResults);
    const modelsToTry: typeof config.fallbacks = [config.primary, ...config.fallbacks];
    const attempts: ModelAttemptResult[] = [];

    for (const model of modelsToTry) {
      const startedAt = Date.now();
      try {
        const rawOutput = await this.deps.modelCaller.call(model, {
          role: config.role,
          event,
          priorRoleResults,
          prompt,
        });
        const verdict = parseWatchdogVerdict(rawOutput);
        attempts.push({ model, succeeded: true, durationMs: Date.now() - startedAt });
        return { role: config.role, attempts, verdict, modelUsed: model, failed: false };
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        attempts.push({
          model,
          succeeded: false,
          errorMessage,
          durationMs: Date.now() - startedAt,
        });
        logger.warn(
          {
            eventId: event.id,
            role: config.role,
            provider: model.provider,
            model: model.model,
            errorMessage,
          },
          'ai-analysis model attempt failed, trying next fallback if any',
        );
      }
    }

    return { role: config.role, attempts, verdict: null, modelUsed: null, failed: true };
  }

  /** Builds the finding for the happy path: every enabled role succeeded. */
  private buildFinding(
    event: WatchdogEvent,
    roleResults: readonly RoleExecutionResult[],
  ): AiAnalysisFinding {
    const lastResult = roleResults[roleResults.length - 1];
    if (lastResult === undefined || lastResult.verdict === null) {
      // Unreachable in practice: the caller only takes this branch when every configured role
      // succeeded. Kept as a real, non-bypassable fallback so a future refactor can never
      // silently produce a finding with no verdict.
      return this.buildFailSafeFinding(event, roleResults);
    }
    return {
      id: randomUUID(),
      event,
      roleResults: [...roleResults],
      analyzedAt: new Date(),
      aiAnalysisFailed: false,
      verdict: lastResult.verdict,
    };
  }

  /**
   * Builds the fail-safe finding: at least one enabled role exhausted every configured model, or
   * no role was configured/enabled at all. Always `recommendedAction: 'alert'`, confidence `0`,
   * and `isLikelyRealThreat: true` — unknown is treated as "could be real" on purpose, so a
   * broken AI pipeline never reads as "nothing to see here".
   */
  private buildFailSafeFinding(
    event: WatchdogEvent,
    roleResults: readonly RoleExecutionResult[],
  ): AiAnalysisFinding {
    const failedRoles = roleResults.filter((result) => result.failed).map((result) => result.role);
    const explanation =
      roleResults.length === 0
        ? 'AI analysis failed: no model role is configured (or enabled) for the security watchdog.'
        : `AI analysis failed: every configured model (primary and all fallbacks) failed for role(s) ${failedRoles.join(', ')}. Escalating to a human rather than staying silent.`;

    const verdict: WatchdogVerdict = {
      isLikelyRealThreat: true,
      confidence: 0,
      explanation,
      recommendedAction: 'alert',
    };

    return {
      id: randomUUID(),
      event,
      roleResults: [...roleResults],
      analyzedAt: new Date(),
      aiAnalysisFailed: true,
      verdict,
    };
  }
}
