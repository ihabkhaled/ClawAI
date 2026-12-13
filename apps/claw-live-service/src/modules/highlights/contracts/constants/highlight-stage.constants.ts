import { HighlightStage } from '@claw/shared-types';

import type { HighlightStageRule } from '../types/highlight-stage.types';

/** Running order. RESEARCH precedes OBSERVE so observers get the brief. */
export const HIGHLIGHT_STAGE_ORDER: readonly HighlightStage[] = [
  HighlightStage.PREFLIGHT,
  HighlightStage.ACQUIRE,
  HighlightStage.SCAN,
  HighlightStage.TRANSCRIBE,
  HighlightStage.RESEARCH,
  HighlightStage.OBSERVE,
  HighlightStage.CANDIDATES,
  HighlightStage.JUDGE,
  HighlightStage.COPY,
  HighlightStage.RENDER,
  HighlightStage.FINALIZE,
];

/**
 * Progress weight (the weights add up to 100) and the share of units that may fail before the stage
 * fails. 1 means a failed unit never fails the stage by itself: RESEARCH may degrade, COPY falls back
 * to a template, and RENDER fails per clip (FINALIZE decides NO_CLIPS).
 *
 * JUDGE is 1 too: its units are `model:P:batch:N`, so one pick whose provider is down fails 20% to
 * 33% of all units and would fail a job whose analysis was already charged. The real rule is the
 * JUDGE handler's `completionFailure`: at least `policy.minJudgeModels` picks, each with at least
 * 90% of its own batches done or at most one of them lost.
 */
export const HIGHLIGHT_STAGE_RULES: Readonly<Record<HighlightStage, HighlightStageRule>> = {
  [HighlightStage.PREFLIGHT]: { weight: 1, maxFailedUnitRatio: 0 },
  [HighlightStage.ACQUIRE]: { weight: 9, maxFailedUnitRatio: 0 },
  [HighlightStage.SCAN]: { weight: 12, maxFailedUnitRatio: 0.1 },
  [HighlightStage.TRANSCRIBE]: { weight: 14, maxFailedUnitRatio: 0.1 },
  [HighlightStage.RESEARCH]: { weight: 5, maxFailedUnitRatio: 1 },
  [HighlightStage.OBSERVE]: { weight: 22, maxFailedUnitRatio: 0.1 },
  [HighlightStage.CANDIDATES]: { weight: 3, maxFailedUnitRatio: 0 },
  [HighlightStage.JUDGE]: { weight: 10, maxFailedUnitRatio: 1 },
  [HighlightStage.COPY]: { weight: 5, maxFailedUnitRatio: 1 },
  [HighlightStage.RENDER]: { weight: 18, maxFailedUnitRatio: 1 },
  [HighlightStage.FINALIZE]: { weight: 1, maxFailedUnitRatio: 0 },
};

/** The unit key of a stage with exactly one unit. */
export const HIGHLIGHT_SINGLE_UNIT_KEY = 'main';

/**
 * The stages whose failure the job survives (`HighlightStageHandler.optional` is true). Continuing a
 * failed job (ADR-270 amendment) does not run such a stage again. A spec pins this list to the
 * handlers, so a stage that becomes optional or required is changed in both places.
 */
export const HIGHLIGHT_OPTIONAL_STAGES: readonly HighlightStage[] = [
  HighlightStage.RESEARCH,
  HighlightStage.COPY,
];
