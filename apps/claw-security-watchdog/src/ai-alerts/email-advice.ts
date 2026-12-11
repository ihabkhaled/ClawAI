import { logger } from '../shared/logger';
import {
  AI_EMAIL_PAUSE_MS,
  AI_EMAIL_READ_TIMEOUT_MS,
  AI_EMAIL_WAIT_MS,
  AI_EXPLANATION_MAX,
  AI_MAX_STEPS,
  AI_STEP_MAX,
} from './ai-alerts.constants';
import type { AiAssessment, AiEmailAdvice, AiVerdict } from './ai-alerts.types';
import { getAiAlertsRuntime, type AiAlertsRuntime } from './index';
import { redactForModel } from './redact-for-model';

const ASSESSMENT_LABELS: Record<AiAssessment, string> = {
  'likely-real': 'Likely a real attack',
  'likely-false-positive': 'Likely a false positive',
  unclear: 'Unclear',
};

/** What a mail client would turn into a link. Single lookarounds, so the scan stays linear. */
const URL_SCHEME = /:\/\//gu;
const BARE_SCHEME = /\b(mailto|tel|data|javascript|file):/giu;
const DOMAIN_DOT = /(?<=[\p{L}\p{N}_-])[.。](?=\p{L}{2})/gu;

/**
 * A model reads text the attacker typed, so its words are hostile too: secrets, addresses, control
 * characters and angle brackets removed, capped, and nothing left that can be clicked.
 */
function hostileText(text: string, max: number): string {
  return redactForModel(text.slice(0, max * 4).normalize('NFKC'), max)
    .replace(URL_SCHEME, '[:]//')
    .replace(BARE_SCHEME, '$1[:]')
    .replace(DOMAIN_DOT, '[.]');
}

export function toEmailAdvice(verdict: AiVerdict): AiEmailAdvice {
  const label = ASSESSMENT_LABELS[verdict.assessment] ?? ASSESSMENT_LABELS.unclear;
  return {
    assessment: `${label} (the model's confidence: ${Math.round(verdict.confidence * 100)}%)`,
    explanation: hostileText(verdict.explanation, AI_EXPLANATION_MAX),
    steps: verdict.suggestedSteps
      .slice(0, AI_MAX_STEPS)
      .map((step) => hostileText(step, AI_STEP_MAX)),
  };
}

/** `work`, or `late` when it takes longer than `ms`. The work itself keeps running. */
async function within<T>(work: Promise<T>, ms: number, late: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<T>((resolve) => {
    timer = setTimeout(resolve, ms, late);
  });
  try {
    return await Promise.race([work, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

type AdviceRuntime = Pick<AiAlertsRuntime, 'analyst' | 'settings' | 'analyses'>;

/**
 * What alert emails take from the AI analysis. Neither method throws or waits long: an explanation
 * is a bonus, and no email is held back or lost for want of one.
 */
export class EmailAdvice {
  private pausedUntil = 0;

  constructor(private readonly runtime: () => AdviceRuntime = getAiAlertsRuntime) {}

  /** Call before claiming the alert for its email, so a restart during the wait loses nothing. */
  async prepare(alert: { _id: string; createdAt: Date }): Promise<void> {
    if (Date.now() < this.pausedUntil) return;
    try {
      const work = this.runtime()
        .analyst.analyseBeforeEmail(alert._id, alert.createdAt)
        .then(() => true);
      if (!(await within(work, AI_EMAIL_WAIT_MS, false))) {
        this.pausedUntil = Date.now() + AI_EMAIL_PAUSE_MS;
        logger.warn({ alertId: alert._id }, 'ai-alerts: too slow, the email leaves without it');
      }
    } catch (error) {
      logger.warn({ error: String(error) }, 'ai-alerts: no explanation for this email');
    }
  }

  /** The stored explanation of this alert, or null: switched off, none, failed or unreadable. */
  async read(alertId: string): Promise<AiEmailAdvice | null> {
    try {
      return await within(this.load(alertId), AI_EMAIL_READ_TIMEOUT_MS, null);
    } catch (error) {
      logger.warn({ error: String(error) }, 'ai-alerts: the explanation could not be read');
      return null;
    }
  }

  private async load(alertId: string): Promise<AiEmailAdvice | null> {
    const { settings, analyses } = this.runtime();
    if (!(await settings.get()).enabled) return null;
    const analysis = await analyses.get(alertId);
    if (analysis?.status !== 'done' || analysis.verdict === null) return null;
    return toEmailAdvice(analysis.verdict);
  }
}

/** One for the whole service, so the pause after a slow model is shared. */
export const emailAdvice = new EmailAdvice();
