import { logger } from '../shared/logger';
import { AI_AUTO_PER_TICK, AI_MAX_OUTPUT_TOKENS } from './ai-alerts.constants';
import type {
  AiAlertSource,
  AiAnalysis,
  AiAnalysisStore,
  AiSettings,
  AiSettingsStore,
  AiUsageStore,
  CallModel,
  ModelAnswer,
} from './ai-alerts.types';
import { buildAnalystPrompt, parseAnalystReply } from './analyst-prompt';
import { ModelCallError } from './connector-model-caller';

export type AnalyseRefusal = 'disabled' | 'daily-cap' | 'alert-not-found' | 'busy';

export type AnalyseResult =
  { ok: true; analysis: AiAnalysis } | { ok: false; refusal: AnalyseRefusal };

export interface AlertAnalystDeps {
  settings: AiSettingsStore;
  usage: AiUsageStore;
  analyses: AiAnalysisStore;
  alerts: AiAlertSource;
  callModel: CallModel;
  now?: () => Date;
}

/** The UTC day the spend cap counts. */
export function usageDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/** One token at X dollars per million costs X micro-dollars. */
function costMicroUsd(settings: AiSettings, inputTokens: number, outputTokens: number): number {
  return Math.ceil(
    inputTokens * settings.inputUsdPerMillion + outputTokens * settings.outputUsdPerMillion,
  );
}

/**
 * Asks a model to explain one alert and stores the answer next to it. That is all it can do: it
 * writes no event, no finding and no block, so nothing a model says (or an attacker makes it say)
 * changes what the watchdog does.
 */
export class AlertAnalyst {
  private readonly inFlight = new Map<string, Promise<AnalyseResult>>();

  constructor(private readonly deps: AlertAnalystDeps) {}

  async analyse(alertId: string, requestedByUserId: string | null): Promise<AnalyseResult> {
    const settings = await this.deps.settings.get();
    if (!settings.enabled) return { ok: false, refusal: 'disabled' };
    if (this.inFlight.has(alertId)) return { ok: false, refusal: 'busy' };
    const running = this.run(alertId, requestedByUserId, settings).finally(() => {
      this.inFlight.delete(alertId);
    });
    this.inFlight.set(alertId, running);
    return running;
  }

  /**
   * For an alert about to be emailed: resolves once its automatic analysis is stored, or at once when
   * none will be made. Joins a call already running, so an alert is never paid for twice.
   */
  async analyseBeforeEmail(alertId: string, alertCreatedAt: Date): Promise<void> {
    const { enabled, enabledAt } = await this.deps.settings.get();
    if (!enabled || enabledAt === null || alertCreatedAt < enabledAt) return;
    await (this.inFlight.get(alertId) ?? this.analyse(alertId, null));
  }

  /** Analyses a few new high alerts. Stops at the first sign the day's budget is spent. */
  async analyseNewAlerts(): Promise<number> {
    const settings = await this.deps.settings.get();
    if (!settings.enabled || settings.enabledAt === null) return 0;
    const ids = await this.deps.alerts.recentHighAlertIds(settings.enabledAt, 30);
    const done = await this.deps.analyses.analysed(ids);
    let count = 0;
    for (const id of ids.filter((candidate) => !done.has(candidate)).slice(0, AI_AUTO_PER_TICK)) {
      const result = await this.analyse(id, null);
      if (!result.ok && (result.refusal === 'disabled' || result.refusal === 'daily-cap')) break;
      if (result.ok) count += 1;
    }
    return count;
  }

  private async run(
    alertId: string,
    requestedByUserId: string | null,
    settings: AiSettings,
  ): Promise<AnalyseResult> {
    // By itself an alert is analysed once: the email path and the timer can both pick it.
    if (requestedByUserId === null) {
      const existing = await this.deps.analyses.get(alertId);
      if (existing !== null) return { ok: true, analysis: existing };
    }
    const now = (this.deps.now ?? (() => new Date()))();
    const detail = await this.deps.alerts.detail(alertId, now);
    if (detail === null) return { ok: false, refusal: 'alert-not-found' };
    const prompt = buildAnalystPrompt(detail);
    // Worst case: about three characters a token, and the whole output allowance.
    const inputEstimate = Math.ceil((prompt.system.length + prompt.user.length) / 3);
    const reserved = costMicroUsd(settings, inputEstimate, AI_MAX_OUTPUT_TOKENS);
    const day = usageDay(now);
    const cap = Math.floor(settings.dailyCapUsd * 1_000_000);
    if (!(await this.deps.usage.reserve(day, reserved, cap))) {
      return { ok: false, refusal: 'daily-cap' };
    }
    const base = { alertId, model: settings.model, requestedByUserId, createdAt: now };
    let answer: ModelAnswer;
    try {
      answer = await this.deps.callModel({
        provider: settings.provider,
        model: settings.model,
        ...prompt,
        maxTokens: AI_MAX_OUTPUT_TOKENS,
      });
    } catch (error) {
      // No answer, nothing billed. The call still counts toward the daily call limit.
      await this.deps.usage.settle(day, -reserved);
      const failure = error instanceof ModelCallError ? error.code : 'model-unreachable';
      logger.warn({ failure }, 'ai-alerts: the model could not be asked');
      return this.store({ ...base, status: 'failed', verdict: null, failure, costMicroUsd: 0 });
    }
    // Without the provider's own counts the worst case stays booked.
    const actual =
      answer.inputTokens === null || answer.outputTokens === null
        ? reserved
        : costMicroUsd(settings, answer.inputTokens, answer.outputTokens);
    await this.deps.usage.settle(day, actual - reserved);
    const verdict = parseAnalystReply(answer.content);
    return this.store({
      ...base,
      status: verdict === null ? 'failed' : 'done',
      verdict,
      failure: verdict === null ? 'unreadable-reply' : null,
      costMicroUsd: actual,
    });
  }

  private async store(analysis: AiAnalysis): Promise<AnalyseResult> {
    await this.deps.analyses.save(analysis);
    return { ok: true, analysis };
  }
}
