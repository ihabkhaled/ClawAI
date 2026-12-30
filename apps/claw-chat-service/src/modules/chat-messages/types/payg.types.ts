import type { PaygHold } from '@claw/shared-entitlements';
import type { PaygSurface } from '@claw/shared-types';
import type { AssembledContext } from './context.types';
import type { DeepResearchJobFunding } from './deep-research-report-funding.types';
import type { ThreadSettings } from './execution.types';

/**
 * How one provider call identifies itself to the PAYG meter.
 *
 * Every field is optional because the chokepoint can derive a correct default
 * from the `TokenLedgerContext` the caller already passes — a surface that is
 * never named still gets metered, which is the whole point. Naming one is how a
 * caller says something the ledger context cannot: the coding agent and the
 * vision-prompt hop both run as `TokenLedgerContext.CHAT`.
 */
export type PaygCallOptions = {
  /** Overrides the surface derived from the token-ledger context. */
  surface?: PaygSurface;
  /** Narrows the surface — the orchestration mode, the lane, the loop turn. */
  workflow?: string;
  /**
   * Idempotency key for the hold. Must be stable across retries of the SAME
   * logical call and distinct between different calls: a compare run needs one
   * per lane and a tool loop one per turn, or N paid turns bill as one.
   * Generated per call when absent.
   */
  requestId?: string;
  /** Thread to notify when the answer was shortened to fit the balance. */
  threadId?: string;
  /**
   * A hold taken by the caller instead of by the chokepoint.
   *
   * Compare reserves every lane up front so a run that cannot be paid for in
   * full is refused before any provider is called. The chokepoint still owns
   * settling it — finalize on success, release on a throw.
   */
  hold?: PaygHold;
  /**
   * A Deep research job pays for this one call: no hold on the user's credit, no count on their allowance. Only an
   * object `issueJobFunding` made from research-service's grant is accepted, once; anything else fails the call.
   */
  jobFunding?: DeepResearchJobFunding;
};

/** What a metered call reports back about its hold. */
export type PaygCallOutcome = {
  hold: PaygHold;
  /** True when the ceiling sent to the provider was reduced to fit the balance. */
  clamped: boolean;
};

/**
 * One orchestration-mode provider call, as the meter needs to see it.
 *
 * The orchestration labs POST straight to ollama-service rather than going
 * through the chat chokepoint, so each of them has to describe its own call.
 * They are wrapped even though local Ollama costs nothing today: the meter
 * short-circuits an exempt provider for free, and the alternative - "these ones
 * are free so skip the wrapper" - is a rule that silently stops being true the
 * day a lab is pointed at a cloud model.
 */
export type PaygOrchestrationCall = {
  userId: string;
  requestId: string;
  provider: string;
  model: string;
  workflow: string;
  promptText: string;
  /**
   * Absent means "no explicit cap was asked for", and the meter then reserves
   * against the same defensive default the request builders apply. Zero would
   * be a different claim entirely - that the caller wanted no output at all.
   */
  requestedMaxOutputTokens?: number;
};

/** What one orchestration call actually used, read off the provider's own reply. */
export type PaygOrchestrationUsage = {
  promptTokens: number;
  completionTokens: number;
};

/**
 * The per-call facts one chokepoint attempt needs, fixed across a credit
 * retry. Only the output ceiling and the PAYG call identity change between the
 * first attempt and the retry; everything here stays the same.
 */
/** What one model call adds to the user's token-quota windows. */
export type ChokepointUsage = {
  inputTokens?: number | undefined;
  outputTokens?: number | undefined;
  cachedPromptTokens?: number | undefined;
  cacheCreationPromptTokens?: number | undefined;
  reasoningTokens?: number | undefined;
  provider: string;
  model: string;
};

export type ChokepointCall = {
  provider: string;
  model: string;
  /** Already resolved for this lane's model (attachment delivery ran once). */
  context: AssembledContext;
  startTime: number;
  usedFallback: boolean;
  threadSettings: ThreadSettings | undefined;
  routingMode: string | undefined;
};
