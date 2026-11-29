import type { TokenUsageSource } from '@claw/shared-types';
import type { JudgeDecision } from '../../../common/enums';
import type { LlmResponse } from './execution.types';

// Feature 1/2 — aggregated token usage consumed by the judge + critic calls
// (cloud or local), tagged so it can be recorded with TokenLedgerContext.JUDGE.
export type JudgeTokenUsage = {
  inputTokens: number;
  outputTokens: number;
  estimated: boolean;
  source: TokenUsageSource;
};

export type CriticEvaluation = {
  feedback: string[];
  score: number;
  summary: string;
  // True when the critic ran and returned (parsed or fallback). False when the
  // user did not request a critic for this run — surfaces "Critic was not
  // requested for this review." in the UI without inferring from feedback length.
  requested: boolean;
  // True when the critic was requested but the LLM response could not be parsed
  // into the structured { score, summary, feedback } shape. UI uses this to
  // distinguish "no feedback because the parse failed" from "no feedback".
  parseFailed?: boolean;
  category: string;
  // "provider/model" of the critic that actually ran. EMPTY STRING when
  // `requested` is false — no critic ran, so none is attributed. Consumers must
  // branch on `requested`, never assume this names a model.
  model: string;
  latencyMs: number;
  // Feature 2 — token usage from the critic call (cloud or local).
  inputTokens?: number;
  outputTokens?: number;
  tokenEstimated?: boolean;
  tokenSource?: TokenUsageSource;
};

export type JudgeResponseType =
  'summary' | 'revised_answer' | 'escalated_answer' | 'verification_note' | 'unavailable';

export type JudgeVerdict = {
  decision: JudgeDecision;
  summary: string;
  reasoning: string;
  confidence: number;
  response: string;
  responseType: JudgeResponseType;
  recommendedChanges: string[];
  model: string;
  latencyMs: number;
  wasFallback?: boolean;
  fallbackState?: 'failed' | 'unavailable';
  // Feature 2 — token usage from the judge call (cloud or local).
  inputTokens?: number;
  outputTokens?: number;
  tokenEstimated?: boolean;
  tokenSource?: TokenUsageSource;
};

export type ParsedJudgeVerdict = {
  decision: JudgeDecision;
  summary: string;
  reasoning: string;
  confidence: number;
  response: string;
  responseType: JudgeResponseType;
  recommendedChanges: string[];
  wasFallback?: boolean;
  fallbackState?: 'failed' | 'unavailable';
};

export type JudgeReviewPayload = {
  version: 1;
  judgeDecision: JudgeDecision;
  judgeModel: string;
  judgeDisplayName: string;
  judgeConfidence: number;
  judgeReasoning: string;
  judgeSummary: string;
  judgeResponse: string;
  judgeResponseType: JudgeResponseType;
  criticModel: string;
  criticDisplayName: string;
  criticFeedback: string[];
  criticScore: number;
  criticSummary: string;
  criticRequested: boolean;
  criticParseFailed: boolean;
  originalExecutionModel: string;
  originalExecutionDisplayName: string;
  originalAnswerSnapshot: string;
  revisedAnswer: string | null;
  escalatedAnswer: string | null;
  judgeLatencyMs: number;
  criticLatencyMs: number;
  judgeTotalLatencyMs: number;
  judgeMetadata: {
    category: string;
    recommendedChanges: string[];
  };
  judgeDialogAvailable: boolean;
  generatedAt: string;
};

export type JudgeRefereeResult = {
  originalResponse: LlmResponse;
  criticEvaluation: CriticEvaluation;
  judgeVerdict: JudgeVerdict;
  revisedResponse?: LlmResponse;
  escalatedResponse?: LlmResponse;
  totalLatencyMs: number;
  // Feature 1/2 — combined critic + judge token usage so the chat service can
  // record it to the usage ledger with TokenLedgerContext.JUDGE.
  tokenUsage?: JudgeTokenUsage;
};

/** One judge or critic to call. `pickedByUser` is what makes it pass the user's plan and price check. */
export type ReviewModelTarget = {
  provider: string;
  model: string;
  pickedByUser?: boolean;
};

export type JudgeRefereeConfig = {
  enabled: boolean;
  category: string | undefined;
  routingMode: string;
  isLocalOnly: boolean;
  // User-selected critic configuration. When `criticEnabled` is true, the
  // critic LLM is invoked using `criticModel` instead of the legacy hardcoded
  // CRITIC_CLOUD_MODELS pick. Plan-feature gating (allowCriticReview) is
  // enforced upstream in AccessControlService at the service boundary, and a
  // defense-in-depth re-check fires inside the manager right before the
  // critic LLM call when `userId` is supplied (slice C backend 3).
  criticEnabled?: boolean;
  criticModel?: string | null;
  // Caller user id, supplied so the manager can run a defense-in-depth
  // assertCanUseCritic check before the critic LLM call. Optional for
  // backward compatibility with legacy call sites and tests that pre-date
  // the gate; when undefined the in-manager check is skipped (the upstream
  // service-boundary gate remains the source of truth).
  userId?: string;
};

export type JudgeRefereeMetadata = {
  judgeEnabled: boolean;
  criticModel: string;
  criticFeedback: string[];
  criticScore: number;
  criticSummary: string;
  criticRequested: boolean;
  criticParseFailed: boolean;
  judgeModel: string;
  judgeDecision: string;
  judgeReasoning: string;
  judgeConfidence: number;
  revisionsCount: number;
  judgeTotalLatencyMs: number;
  judgeErrorState?: 'failed' | 'unavailable' | null;
  judgeReview: JudgeReviewPayload;
  // Feature 2 — token usage transparency for the judge/critic pipeline.
  judgeInputTokens?: number;
  judgeOutputTokens?: number;
  judgeTokenEstimated?: boolean;
  judgeTokenSource?: TokenUsageSource;
};
