import type { ModelAccessor } from '@prisma/orm-postgres/orm-client';
import type {
  Contract,
  HighlightJob,
  HighlightJobModel,
  HighlightJobStatus,
  HighlightStageRun,
  HighlightWorkUnit,
} from '../../../../generated/prisma';
import type {
  HighlightErrorCode,
  HighlightPauseReason,
  HighlightPlanPolicy,
  HighlightPolicySettings,
  HighlightStage,
} from '@claw/shared-types';

import type {
  HighlightJobLease,
  HighlightJobRuntime,
} from '../../contracts/types/highlight-job.types';
import type { HighlightStageHandler } from '../../contracts/types/highlight-stage.types';
import type { HighlightStageResultKind } from '../enums/highlight-stage-result-kind.enum';
import type { HighlightLeaseKeeper } from '../managers/highlight-lease-keeper.manager';

export type HighlightEngineTimings = {
  leaseMs: number;
  heartbeatMs: number;
  reconcileMs: number;
  abortGraceMs: number;
  shutdownGraceMs: number;
};

/** The row a claim returns. `staleClaims` already counts this claim. */
export type HighlightClaim = {
  id: string;
  generation: number;
  status: HighlightJobStatus;
  staleClaims: number;
};

export type HighlightJobRow = HighlightJob & { models: HighlightJobModel[] };
export type HighlightStageRunRow = HighlightStageRun;
export type HighlightUnitRow = HighlightWorkUnit;

/** How a claim is given back without ending the job. */
export type HighlightLeaseRelease = {
  /**
   * True: a clean hand-back (shutdown, hold, a backoff wait, a status change). It does not count as
   * a stale claim and the units that were running keep their attempt. False: the engine itself
   * failed, so the claim stays counted towards the poison limit.
   */
  clean: boolean;
  resumeAt?: Date | null;
};

/** The claimed job one runner works on. */
export type HighlightJobSession = {
  lease: HighlightJobLease;
  keeper: HighlightLeaseKeeper;
  policy: HighlightPolicySettings;
  plan: HighlightPlanPolicy;
  /** Read when the job is claimed; each stage reloads it (see HighlightStageRunner). */
  job: HighlightJobRuntime;
  startedAt: Date;
};

export type HighlightStageResult =
  | { kind: HighlightStageResultKind.NEXT }
  | { kind: HighlightStageResultKind.PAUSE; reason: HighlightPauseReason }
  | { kind: HighlightStageResultKind.WAIT; resumeAt: Date }
  | { kind: HighlightStageResultKind.FAIL; errorCode: HighlightErrorCode }
  | { kind: HighlightStageResultKind.REWOUND }
  | { kind: HighlightStageResultKind.INTERRUPTED };

/** What settling one unit asks of the wave beyond the unit itself. */
export type HighlightUnitSettlement = {
  /** The job went back to an earlier stage: leave this one. */
  rewound?: boolean;
  /** The unit's failure ends the whole stage with this code. */
  stageError?: HighlightErrorCode;
};

/** One wave of one stage, as the wave pool runs it. */
export type HighlightWaveRequest = {
  session: HighlightJobSession;
  handler: HighlightStageHandler;
  job: HighlightJobRuntime;
  phase: number;
};

/** How long what a job leaves behind is kept, in hours. */
export type HighlightJobRetention = {
  /** The source copy, from the ACTIVE policy. */
  sourceHours: number;
  /** The results, from the policy version the job was started under (ADR-249). */
  resultHours: number;
};

/** A stage run reduced to what progress needs. */
export type HighlightStageProgressRow = {
  stage: HighlightStage;
  finished: boolean;
};

/** The next thing to do with a stage's units. */
export type HighlightWavePlan = {
  /** The lowest phase that still has a unit to run, or null when every unit ended. */
  openPhase: number | null;
  /** The phase `planPhase` may be asked for now, or null. */
  askPhase: number | null;
};

/** The bounded wait for handlers after their signal aborted. */
export type HighlightAbortGate = {
  passed: Promise<void>;
  isExpired: () => boolean;
  dispose: () => void;
};

/** What one run of the wave pool has seen so far. */
export type HighlightWaveState = {
  running: Map<string, Promise<void>>;
  pause: HighlightPauseReason | null;
  rewound: boolean;
  /** Set by a unit whose failure ends the stage. */
  stageError: HighlightErrorCode | null;
  /** The first engine error (a database failure, say); thrown once the wave drained. */
  failure: { error: unknown } | null;
};

/** A claimed job this process is working on. */
export type HighlightActiveRun = {
  keeper: HighlightLeaseKeeper;
  /** A cancel or delete: it does not use a work slot and the feature gate does not stop it. */
  cleanup: boolean;
  done: Promise<void>;
};

/** What the ACTIVE policy lets the engine do right now. */
export type HighlightEngineGate = {
  /** False when the active policy cannot be read at all. */
  readable: boolean;
  open: boolean;
  workSlots: number;
};

/** The fields a condition on a work unit reads. */
export type HighlightUnitFields = ModelAccessor<Contract, 'HighlightWorkUnit'>;
