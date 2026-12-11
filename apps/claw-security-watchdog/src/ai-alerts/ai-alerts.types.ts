import type { AlertDetail } from '../explorer/alert-detail';
import type { AiProvider } from './ai-alerts.constants';

export interface AiSettings {
  enabled: boolean;
  provider: AiProvider;
  model: string;
  dailyCapUsd: number;
  inputUsdPerMillion: number;
  outputUsdPerMillion: number;
  /** When it was last switched on: only alerts created after this are analysed by themselves. */
  enabledAt: Date | null;
  updatedAt: Date | null;
  updatedByUserId: string | null;
}

export type AiSettingsInput = Pick<
  AiSettings,
  'enabled' | 'provider' | 'model' | 'dailyCapUsd' | 'inputUsdPerMillion' | 'outputUsdPerMillion'
>;

export type AiAssessment = 'likely-real' | 'likely-false-positive' | 'unclear';

/** Everything the model may say. There is deliberately no field that asks for an action. */
export interface AiVerdict {
  assessment: AiAssessment;
  confidence: number;
  explanation: string;
  suggestedSteps: string[];
}

/** A verdict as an email prints it: plain one-line strings, already redacted, capped and defanged. */
export interface AiEmailAdvice {
  assessment: string;
  explanation: string;
  steps: string[];
}

export type AiFailureCode =
  'connector-unavailable' | 'model-unreachable' | 'model-refused' | 'unreadable-reply';

export interface AiAnalysis {
  alertId: string;
  status: 'done' | 'failed';
  verdict: AiVerdict | null;
  failure: AiFailureCode | null;
  model: string;
  costMicroUsd: number;
  /** An admin's user id, or null when the alert was analysed by itself. */
  requestedByUserId: string | null;
  createdAt: Date;
}

export interface AiUsage {
  spentMicroUsd: number;
  calls: number;
}

export interface AiSettingsStore {
  get(): Promise<AiSettings>;
  save(input: AiSettingsInput, userId: string, now: Date): Promise<AiSettings>;
}

export interface AiUsageStore {
  /** Books the worst-case cost before the call. False when it would pass either daily limit. */
  reserve(day: string, microUsd: number, capMicroUsd: number): Promise<boolean>;
  /** Replaces the booked amount with what the call really cost. */
  settle(day: string, differenceMicroUsd: number): Promise<void>;
  get(day: string): Promise<AiUsage>;
}

export interface AiAnalysisStore {
  save(analysis: AiAnalysis): Promise<void>;
  get(alertId: string): Promise<AiAnalysis | null>;
  recent(limit: number): Promise<AiAnalysis[]>;
  /** The ids among `alertIds` that already have an analysis. */
  analysed(alertIds: readonly string[]): Promise<Set<string>>;
}

export interface AiAlertSource {
  detail(alertId: string, now: Date): Promise<AlertDetail | null>;
  /** Newest high-severity threat alerts created since `since`. */
  recentHighAlertIds(since: Date, limit: number): Promise<string[]>;
}

export interface ModelCall {
  provider: AiProvider;
  model: string;
  system: string;
  user: string;
  maxTokens: number;
}

export interface ModelAnswer {
  content: string;
  inputTokens: number | null;
  outputTokens: number | null;
}

export type CallModel = (call: ModelCall) => Promise<ModelAnswer>;
