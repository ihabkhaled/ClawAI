import { logger } from '../shared/logger';
import { AI_AUTO_PER_TICK, AI_MAX_OUTPUT_TOKENS } from './ai-alerts.constants';
import type {
  AiAlertSource,
  AiAnalysis,
  AiAnalysisStore,
  AiSettings,
  AiSettingsStore,
  AiCallThrottle,
  CallModel,
  ModelAnswer,
} from './ai-alerts.types';
import { buildAnalystPrompt, parseAnalystReply } from './analyst-prompt';
import { ModelCallError } from './connector-model-caller';

export type AnalyseRefusal = 'disabled' | 'throttled' | 'alert-not-found' | 'busy';

export type AnalyseResult =
  { ok: true; analysis: AiAnalysis } | { ok: false; refusal: AnalyseRefusal };

export interface AlertAnalystDeps {
  settings: AiSettingsStore;
  throttle: AiCallThrottle;
  analyses: AiAnalysisStore;
  alerts: AiAlertSource;
  callModel: CallModel;
  now?: () => Date;
}

/**
 * Asks a model to explain one alert and stores the answer next to it. That is all it can do: it
 * writes no event, no finding and no block, so nothing a model says (or an attacker makes it say)
 * changes what the watchdog does.
 *
 * Only the timer and the before-email path call it: no HTTP route does (ADR-290). The call uses no
 * credit and no quota, so the fixed throttle is what bounds it.
 */
export class AlertAnalyst {
  private readonly inFlight = new Map<string, Promise<AnalyseResult>>();

  constructor(private readonly deps: AlertAnalystDeps) {}

  async analyse(alertId: string): Promise<AnalyseResult> {
    const settings = await this.deps.settings.get();
    if (!settings.enabled) return { ok: false, refusal: 'disabled' };
    if (this.inFlight.has(alertId)) return { ok: false, refusal: 'busy' };
    const running = this.run(alertId, settings).finally(() => {
      this.inFlight.delete(alertId);
    });
    this.inFlight.set(alertId, running);
    return running;
  }

  /**
   * For an alert about to be emailed: resolves once its automatic analysis is stored, or at once when
   * none will be made now. Joins a call already running, so an alert is never asked about twice.
   */
  async analyseBeforeEmail(alertId: string, alertCreatedAt: Date): Promise<void> {
    const { enabled, enabledAt } = await this.deps.settings.get();
    if (!enabled || enabledAt === null || alertCreatedAt < enabledAt) return;
    await (this.inFlight.get(alertId) ?? this.analyse(alertId));
  }

  /** Analyses a few new high alerts. Stops when throttled: a later tick picks the rest up. */
  async analyseNewAlerts(): Promise<number> {
    const settings = await this.deps.settings.get();
    if (!settings.enabled || settings.enabledAt === null) return 0;
    const ids = await this.deps.alerts.recentHighAlertIds(settings.enabledAt, 30);
    const done = await this.deps.analyses.analysed(ids);
    let count = 0;
    for (const id of ids.filter((candidate) => !done.has(candidate)).slice(0, AI_AUTO_PER_TICK)) {
      const result = await this.analyse(id);
      if (!result.ok && (result.refusal === 'disabled' || result.refusal === 'throttled')) break;
      if (result.ok) count += 1;
    }
    return count;
  }

  private async run(alertId: string, settings: AiSettings): Promise<AnalyseResult> {
    // An alert is analysed once: the email path and the timer can both pick it.
    const existing = await this.deps.analyses.get(alertId);
    if (existing !== null) return { ok: true, analysis: existing };
    const now = (this.deps.now ?? (() => new Date()))();
    const detail = await this.deps.alerts.detail(alertId, now);
    if (detail === null) return { ok: false, refusal: 'alert-not-found' };
    const prompt = buildAnalystPrompt(detail);
    // Counted before the call, so a call that fails counts too.
    if (!(await this.deps.throttle.take(now))) return { ok: false, refusal: 'throttled' };
    const base = { alertId, model: settings.model, requestedByUserId: null, createdAt: now };
    let answer: ModelAnswer;
    try {
      answer = await this.deps.callModel({
        provider: settings.provider,
        model: settings.model,
        ...prompt,
        maxTokens: AI_MAX_OUTPUT_TOKENS,
      });
    } catch (error) {
      const failure = error instanceof ModelCallError ? error.code : 'model-unreachable';
      logger.warn({ failure }, 'ai-alerts: the model could not be asked');
      return this.store({ ...base, status: 'failed', verdict: null, failure });
    }
    const verdict = parseAnalystReply(answer.content);
    return this.store({
      ...base,
      status: verdict === null ? 'failed' : 'done',
      verdict,
      failure: verdict === null ? 'unreadable-reply' : null,
    });
  }

  private async store(analysis: AiAnalysis): Promise<AnalyseResult> {
    await this.deps.analyses.save(analysis);
    return { ok: true, analysis };
  }
}
