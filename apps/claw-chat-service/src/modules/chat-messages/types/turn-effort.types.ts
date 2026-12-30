import type { ClawEffortProfile } from '@claw/shared-types';

/** What one turn knows about effort: what was picked, and what each model could not do. */
export type TurnEffortScope = {
  readonly effort: ClawEffortProfile | undefined;
  readonly noticed: Map<string, ClawEffortProfile | null>;
  /** The models a level was actually attached to; only their refusals are worth a retry without it. */
  readonly sent: Set<string>;
};

/** Stored on an answer whose model lacks the picked level. `applied` null = the model has no effort setting. */
export type EffortNotice = {
  readonly requested: ClawEffortProfile;
  readonly applied: ClawEffortProfile | null;
};

/** The model one call goes to. */
export type EffortTarget = { readonly provider: string; readonly model: string };
