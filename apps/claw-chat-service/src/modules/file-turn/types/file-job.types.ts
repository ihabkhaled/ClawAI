import type { FileStepName } from '../enums/file-step-name.enum';

/** Told when a step of the file work starts (`active`) and when it is over (`completed`). */
export type FileStepSink = (step: FileStepName, state: 'active' | 'completed') => void;

/** The file work of one turn: how long it may take, and whether the user stopped it. */
export type FileJob = {
  /** Aborts when the user presses Stop, never when a newer run takes the thread's key over. */
  signal: AbortSignal;
  /** Milliseconds left before the turn has to answer; all of them until the work starts. */
  msLeft: () => number;
  stopped: () => boolean;
  /** Takes the thread's Stop key. Called when the turn is known to be file work, and only then. */
  start: () => void;
  /** The work moves on to this step; the step before it is over. The same step twice says nothing. */
  step: (name: FileStepName) => void;
  close: () => void;
};
