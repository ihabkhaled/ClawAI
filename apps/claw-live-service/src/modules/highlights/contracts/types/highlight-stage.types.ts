import type {
  HighlightErrorCode,
  HighlightPauseReason,
  HighlightPlanPolicy,
  HighlightPolicySettings,
  HighlightStage,
} from '@claw/shared-types';

import type { PrismaSession } from '../../../../generated/prisma/client';
import type { HighlightUnitOutcomeKind } from '../enums/highlight-unit-outcome-kind.enum';
import type { HighlightJobLease, HighlightJobRuntime } from './highlight-job.types';
import type { HighlightJsonValue } from './highlight-json.types';

/** The interactive-transaction client of a fenced write. */
export type FencedTx = PrismaSession;

export type HighlightStageRule = {
  weight: number;
  /**
   * Above this share of failed units the stage fails. 1 means a failed unit never fails the stage
   * by itself; the stage handler's `completionFailure` then enforces the real rule.
   */
  maxFailedUnitRatio: number;
};

export type StageContext = {
  readonly lease: HighlightJobLease;
  readonly job: HighlightJobRuntime;
  /**
   * The policy version the job pinned, with the optional settings it carries (absent = the server default).
   * The kill switch and retention use the active one.
   */
  readonly policy: HighlightPolicySettings;
  /** The job's plan row in the pinned policy. */
  readonly plan: HighlightPlanPolicy;
};

/**
 * A unit `plan` or `planPhase` wants. `unitKey` is unique within the job and stage.
 *
 * `phase` orders the units of one stage into waves. The engine starts phase k + 1 only after every
 * phase-k unit has ended (DONE or FAILED; a unit waiting out a retry backoff or a pause has not
 * ended), and units of one phase may run in parallel up to `concurrency`. A stage with one wave
 * uses phase 0 for every unit. Examples: RESEARCH is identify (phase 0), then query:N (phase 1, N
 * comes from identify's reply), then brief (phase 2); CANDIDATES is window:N (phase 0), then merge
 * (phase 1). The phase is stored in `highlight_work_units.phase`.
 */
export type UnitSpec = {
  unitKey: string;
  /** 0 for the first wave. A unit never moves to another phase. */
  phase: number;
  input?: HighlightJsonValue;
};

/** A stored unit being run. `attempts` counts this attempt. */
export type WorkUnit = {
  id: string;
  stage: HighlightStage;
  unitKey: string;
  phase: number;
  attempts: number;
  input: HighlightJsonValue;
};

export type UnitDoneOutcome = {
  kind: HighlightUnitOutcomeKind.DONE;
  result: HighlightJsonValue;
  /** The unit used a fallback; the stage ends DEGRADED. */
  degraded?: boolean;
};

/** A transient failure: retried with backoff up to the attempt limit. */
export type UnitRetryOutcome = {
  kind: HighlightUnitOutcomeKind.RETRY;
  errorCode: HighlightErrorCode;
};

/** A permanent failure of this unit. */
export type UnitFailOutcome = {
  kind: HighlightUnitOutcomeKind.FAIL;
  errorCode: HighlightErrorCode;
  /** With HIGHLIGHT_ASSET_MISSING: rewind once to the stage that produces the file. */
  rewindTo?: HighlightStage;
  /** No other unit of the stage can succeed: it fails now with this code and starts no more. */
  endsStage?: boolean;
};

/** The job becomes PAUSED_CREDITS. The unit stays pending. */
export type UnitPauseOutcome = {
  kind: HighlightUnitOutcomeKind.PAUSE;
  reason: HighlightPauseReason;
};

export type UnitOutcome = UnitDoneOutcome | UnitRetryOutcome | UnitFailOutcome | UnitPauseOutcome;

/** What `completionFailure` is given about the stage's units. */
export type HighlightUnitTally = {
  unitKey: string;
  phase: number;
  failed: boolean;
  /** The stored result of a DONE unit. */
  result: HighlightJsonValue | null;
};

/**
 * One pipeline stage. Register in `onModuleInit` with HighlightStageRegistryPort. A duplicate
 * stage fails boot; a stage nobody registered disables only the Highlight engine (see
 * HighlightStageRegistryPort).
 *
 * Handlers that hold worker-side resources (leases, child processes) release them in
 * `onModuleDestroy` or `beforeApplicationShutdown`, never in `onApplicationShutdown`: Nest runs
 * that one only after the HTTP server has closed.
 */
export type HighlightStageHandler = {
  readonly stage: HighlightStage;
  /** A failed optional stage degrades the job instead of failing it. */
  readonly optional: boolean;
  /** Units of this job that may run at once. */
  concurrency(ctx: StageContext): number;
  isApplicable(ctx: StageContext): boolean;
  /**
   * The first wave (phase 0), and any later unit whose key and input do not depend on an earlier
   * result (give it its phase number). Must be deterministic: a resumed job plans the same units,
   * and a unit that already exists is not created again.
   */
  plan(ctx: StageContext): Promise<UnitSpec[]>;
  /**
   * Plans a later wave from the results of the earlier ones. The engine calls it once every unit of
   * the previous phase has ended, and only when no unit of phase `phase` exists yet (so a resumed job
   * never asks twice), with `phase` = that phase + 1 and `finished` = every unit of the stage with a
   * lower phase (including their stored results). Every returned spec must carry exactly `phase`.
   * An empty list ends the asking: the stage plans no further wave here (a higher phase that `plan`
   * already returned still runs). Must be deterministic for the same `finished`. Absent: the stage
   * has only what `plan` returned.
   *
   * `highlight_stage_runs.unitsTotal` grows each time a wave is planned, so the engine must keep a
   * job's progress from going down when that happens.
   */
  planPhase?(
    ctx: StageContext,
    phase: number,
    finished: readonly HighlightUnitTally[],
  ): Promise<UnitSpec[]>;
  /** `signal` aborts on lease loss, cancel and shutdown; pass it to every child process and call. */
  runUnit(
    ctx: StageContext,
    unit: WorkUnit,
    signal: AbortSignal,
    progress: (fraction: number) => void,
  ): Promise<UnitOutcome>;
  /** Called inside the fenced transaction that marks the unit DONE: results commit together. */
  persist(tx: FencedTx, ctx: StageContext, unit: WorkUnit, outcome: UnitOutcome): Promise<void>;
  /**
   * Optional extra rule checked when every unit has ended (for example, at least two judge models
   * succeeded). A code fails the stage. JUDGE relies on it: its `maxFailedUnitRatio` is 1, so the
   * handler itself requires at least `policy.minJudgeModels` picks that each finished at least 90%
   * of their own batches or lost at most one of them (the tolerance applies per pick, not over all
   * units).
   */
  completionFailure?(
    ctx: StageContext,
    units: readonly HighlightUnitTally[],
  ): HighlightErrorCode | null;
};
