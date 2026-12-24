import type { VideoShotKind } from '../../../generated/prisma';
import type { VideoProjectSettings } from './video-project-settings.types';
import type { VideoProjectWithShots } from './video-project-store.types';

/** The answer of `check`: keep going, or the user asked to stop. */
export type RunCheck = 'GO' | 'STOP';

/** What one step of a run ended with: the step is done, or the whole project is finished. */
export type StepOutcome = 'NEXT' | 'ENDED';

/** The two audio rows of a project. */
export type AudioKind = typeof VideoShotKind.VOICE | typeof VideoShotKind.MUSIC;

/** What one run of one project knows: who it is, the numbers of this run, and how to look at the row. */
export interface RunContext {
  readonly projectId: string;
  readonly userId: string;
  /** The lease owner id of this worker. */
  readonly owner: string;
  readonly settings: VideoProjectSettings;
  /** Aborted when this worker no longer holds the lease. */
  readonly signal: AbortSignal;
  /** The project as it is now, with its shots. */
  project(): Promise<VideoProjectWithShots>;
  /** 'STOP' when the user asked to stop. Throws LeaseLostError when another worker owns the project. */
  check(): Promise<RunCheck>;
  /** True when work should end now (stop or lease lost). Never throws. */
  shouldEnd(): Promise<boolean>;
  /** True when this worker no longer holds the lease. Never throws, never reads the database. */
  leaseLost(): boolean;
  /** Throws LeaseLostError when the lease is gone: called before a write that follows a long wait. */
  assertHeld(): void;
}

export type StepEnd = 'DONE' | 'STOP';

export type AssembleEnd =
  { kind: 'OK'; fileId: string } | { kind: 'STOP' } | { kind: 'FAILED'; code: string };
