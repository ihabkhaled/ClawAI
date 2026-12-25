import { MAX_HISTORY_INPUT_TOKENS } from '../constants/context-composer.constants';
import { OUTPUT_BOUNDS_SAFETY_MARGIN } from '../constants/output-token-bounds.constants';
import type { AssembledContext } from '../types/context.types';
import type { PlanInputRoom } from '../types/plan-input-room.types';
import { nativeMediaTokenEstimate } from './native-audio.utility';

/**
 * The room a plan's per-call input limit leaves. Files, evidence, memories and packs are shares of what remains after
 * the fixed text and the user's own message, so those are never squeezed out. Undefined when there is no limit, or
 * when the message and fixed text alone do not fit: nothing is cut and auth-service refuses as before.
 */
export function planInputRoomOf(
  limitTokens: number | null,
  ownMessageTokens: number,
  fixedTokens: number,
): PlanInputRoom | undefined {
  if (limitTokens === null) {
    return undefined;
  }
  const planInputTokens = limitTokens - OUTPUT_BOUNDS_SAFETY_MARGIN;
  const planSharedTokens = planInputTokens - ownMessageTokens - fixedTokens;
  return planSharedTokens > 0 ? { planInputTokens, planSharedTokens } : undefined;
}

/** The room a budget or settings already carry, if any. */
export function planRoomOf(source: Partial<PlanInputRoom> | undefined): PlanInputRoom | undefined {
  const { planInputTokens, planSharedTokens } = source ?? {};
  return planInputTokens === undefined || planSharedTokens === undefined
    ? undefined
    : { planInputTokens, planSharedTokens };
}

/** `target` carrying the room of `source`; `target` itself when there is none. */
export function withPlanInputRoom<T extends object | undefined>(
  target: T,
  source: Partial<PlanInputRoom> | undefined,
): T | (T & PlanInputRoom) {
  const room = planRoomOf(source);
  return room === undefined ? target : { ...target, ...room };
}

/** A model's input tokens for media shares: the window less the answer, and never past the plan's room. */
export function planBoundedInputTokens(budget: AssembledContext['modelBudget']): number {
  return Math.max(
    0,
    Math.min(
      budget.contextWindowTokens - budget.reservedOutputTokens,
      budget.planSharedTokens ?? Number.MAX_SAFE_INTEGER,
    ),
  );
}

/** How much smaller the plan made the history room than the model's window alone would; 0 when the window binds. */
export function historyTokensTakenByPlan(budget: AssembledContext['modelBudget']): number {
  const window = budget.contextWindowTokens - budget.reservedOutputTokens;
  const historyOf = (inputRoom: number): number =>
    Math.max(
      0,
      Math.min(
        inputRoom - budget.systemOverheadTokens - budget.toolOverheadTokens,
        MAX_HISTORY_INPUT_TOKENS,
      ),
    );
  return historyOf(window) - historyOf(Math.min(window, budget.planInputTokens ?? window));
}

/**
 * The prompt tokens a context already holds, as the credit hold will count them: the text is cut to `tokenBudget`,
 * and native audio and video ride on top.
 */
export function contextPromptTokens(context: AssembledContext): number {
  const text =
    (context.modelBudget?.systemOverheadTokens ?? 0) +
    (context.modelBudget?.toolOverheadTokens ?? 0) +
    (context.conversationManifest?.estimatedInputTokens ?? 0) +
    (context.crossThread?.estimatedTokens ?? 0);
  return Math.min(context.tokenBudget, text) + nativeMediaTokenEstimate(context);
}
