import type { WatchdogEvent } from '../shared/event-bus';

/**
 * A model/provider reference, in the same `{ provider, model }` shape used across the monorepo's
 * routing layer (`PlannerCandidate`, `AIRoutePlanFallback` in
 * `apps/claw-routing-service/src/modules/intelligence/types/ai-route-plan.types.ts`). Kept
 * provider-agnostic on purpose: this module never hardcodes "Ollama Cloud" or "OpenAI" logic, it
 * only carries the reference through to whatever {@link ModelCaller} is injected.
 */
export interface ModelRef {
  provider: string;
  model: string;
  /** Optional human-readable name, for audit logs and future admin UI. Never used for matching. */
  displayName?: string;
}

/**
 * The AI model "roles" this pipeline runs a suspicious event through, in a fixed pipeline order
 * (see `ROLE_EXECUTION_ORDER` in `role-config.ts`). Five is the ceiling the task set; three
 * (`triage`, `deep-analysis`, `false-positive-check`) are enabled by default — see
 * `DEFAULT_WATCHDOG_ROLE_CONFIGS`.
 */
export type WatchdogAnalysisRole =
  'triage' | 'deep-analysis' | 'false-positive-check' | 'impact-assessment' | 'remediation-advice';

/**
 * One role's model configuration: a primary model plus up to 3 fallbacks, tried strictly in
 * order. This is the shape this module expects to read from the admin-settings-owned
 * `watchdog_model_config` Mongo collection — see `role-config.ts`'s
 * `WatchdogModelRoleConfigDocument` for the exact document contract and the integration note
 * about where that collection is expected to live.
 */
export interface WatchdogModelRoleConfig {
  role: WatchdogAnalysisRole;
  primary: ModelRef;
  /** Tried in order after `primary` fails. The task caps this at 3; nothing here enforces that cap — an admin UI should. */
  fallbacks: ModelRef[];
  /** Defaults to `true` when omitted. Lets an admin turn a role off without deleting its model config. */
  enabled?: boolean;
}

/**
 * The structured verdict one model role produces for one event. This exact shape is the task's
 * contract and is validated by `verdict-schema.ts` before it is ever trusted.
 */
export interface WatchdogVerdict {
  isLikelyRealThreat: boolean;
  /** In `[0, 1]`. */
  confidence: number;
  explanation: string;
  recommendedAction: 'none' | 'alert' | 'auto-act';
}

/** One attempt to call one model for one role. Recorded whether it succeeded or failed. */
export interface ModelAttemptResult {
  model: ModelRef;
  succeeded: boolean;
  /** Present only when `succeeded` is false. */
  errorMessage?: string;
  durationMs: number;
}

/** The outcome of running one role's full fallback chain for one event. */
export interface RoleExecutionResult {
  role: WatchdogAnalysisRole;
  /** Every model tried, in order, primary first. */
  attempts: ModelAttemptResult[];
  /** Non-null iff some model in the chain succeeded and produced a valid verdict. */
  verdict: WatchdogVerdict | null;
  /** The model that actually produced `verdict`, or `null` when every model failed. */
  modelUsed: ModelRef | null;
  /** True iff every model in this role's chain (primary + all fallbacks) failed. */
  failed: boolean;
}

/**
 * The full internal result of analyzing one `WatchdogEvent` — everything the pipeline knows,
 * before it is projected down to the narrower `watchdog_findings` Mongo document shape
 * (`findings-repository.ts`'s `toWatchdogFindingDocument`, which must stay in lockstep with
 * `auto-action/types.ts`'s `WatchdogFindingDocument` — that module is this pipeline's downstream
 * consumer for `recommendedAction: 'auto-act'` findings).
 */
export interface AiAnalysisFinding {
  id: string;
  event: WatchdogEvent;
  verdict: WatchdogVerdict;
  roleResults: RoleExecutionResult[];
  analyzedAt: Date;
  /**
   * True iff this is the fail-safe finding written because at least one enabled role exhausted
   * every configured model (or no role was configured at all). See `pipeline.ts`'s
   * `buildFailSafeFinding` — fail toward alerting a human, never toward silence.
   */
  aiAnalysisFailed: boolean;
}
