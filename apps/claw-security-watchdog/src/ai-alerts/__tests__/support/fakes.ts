import type { AlertDetail } from '../../../explorer/alert-detail';
import { AI_MAX_CALLS_PER_HOUR, AI_MAX_CALLS_PER_MINUTE } from '../../ai-alerts.constants';
import type {
  AiAlertSource,
  AiAnalysis,
  AiAnalysisStore,
  AiSettings,
  AiSettingsInput,
  AiSettingsStore,
  AiCallThrottle,
} from '../../ai-alerts.types';

export const ALERT_ID = '0b6f3a1e-1111-4222-8333-444455556666';

export function alertDetail(
  overrides: { path?: string; userAgent?: string; explanation?: string } = {},
): AlertDetail {
  return {
    alert: {
      id: ALERT_ID,
      kind: 'attack-signature',
      domain: 'log',
      severity: 'high',
      outcome: 'served',
      occurrenceCount: 3,
      source: '11.22.33.44',
      explanation: overrides.explanation ?? 'Attack signature from 11.22.33.44',
    },
    evidence: {
      method: 'GET',
      path: overrides.path ?? '/search?q=1+union+select',
      status: 200,
      userAgent: overrides.userAgent ?? 'sqlmap/1.7',
      referer: '-',
      line: 'the raw log line that must never be sent',
      matches: [{ category: 'sql-injection', part: 'query', pattern: 'union select' }],
    },
    guidance: null,
    context: { relatedAlerts: 2, signedInAt: null },
  } as unknown as AlertDetail;
}

export const ENABLED: AiSettings = {
  enabled: true,
  provider: 'GEMINI',
  model: 'gemini-3.1-flash-lite',
  enabledAt: new Date('2026-12-11T00:00:00Z'),
  updatedAt: new Date('2026-12-11T00:00:00Z'),
  updatedByUserId: 'admin-1',
};

export class FakeAiSettings implements AiSettingsStore {
  value: AiSettings = ENABLED;

  async get(): Promise<AiSettings> {
    return this.value;
  }

  async save(input: AiSettingsInput, userId: string, now: Date): Promise<AiSettings> {
    this.value = {
      ...input,
      enabledAt: input.enabled ? now : null,
      updatedAt: now,
      updatedByUserId: userId,
    };
    return this.value;
  }
}

export class FakeAiThrottle implements AiCallThrottle {
  taken: Date[] = [];

  async take(now: Date): Promise<boolean> {
    const lastMinute = this.since(now, 60_000);
    const lastHour = this.since(now, 3_600_000);
    if (lastMinute >= AI_MAX_CALLS_PER_MINUTE || lastHour >= AI_MAX_CALLS_PER_HOUR) return false;
    this.taken.push(now);
    return true;
  }

  async callsLastHour(now: Date): Promise<number> {
    return this.since(now, 3_600_000);
  }

  private since(now: Date, milliseconds: number): number {
    return this.taken.filter((at) => now.getTime() - at.getTime() < milliseconds).length;
  }
}

export class FakeAiAnalyses implements AiAnalysisStore {
  saved = new Map<string, AiAnalysis>();

  async save(analysis: AiAnalysis): Promise<void> {
    this.saved.set(analysis.alertId, analysis);
  }

  async get(alertId: string): Promise<AiAnalysis | null> {
    return this.saved.get(alertId) ?? null;
  }

  async recent(): Promise<AiAnalysis[]> {
    return [...this.saved.values()];
  }

  async analysed(ids: readonly string[]): Promise<Set<string>> {
    return new Set(ids.filter((id) => this.saved.has(id)));
  }
}

export class FakeAiAlerts implements AiAlertSource {
  ids: string[] = [ALERT_ID];

  async detail(alertId: string): Promise<AlertDetail | null> {
    return this.ids.includes(alertId) ? alertDetail() : null;
  }

  async recentHighAlertIds(): Promise<string[]> {
    return this.ids;
  }
}

export const GOOD_REPLY = JSON.stringify({
  assessment: 'likely-real',
  confidence: 0.9,
  explanation: 'The request tries to read the database.',
  suggestedSteps: ['Check the query logs.'],
});
