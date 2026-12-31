import type { ClawEffortProfile } from '@claw/shared-types';

/** What one turn knows about effort: what was picked, and what each model could not do. */
export type TurnEffortScope = {
  readonly effort: ClawEffortProfile | undefined;
  readonly noticed: Map<string, ClawEffortProfile | null>;
  /** What was actually attached per model; only a refusal of such a call is worth a retry without it. */
  readonly sent: Map<string, SentEffort>;
};

/** The word that went to the provider, and whether the user picked it or the platform's default did. */
export type SentEffort = { readonly value: string; readonly byDefault: boolean };

/** Stored on an answer whose model lacks the picked level. `applied` null = the model has no effort setting. */
export type EffortNotice = {
  readonly requested: ClawEffortProfile;
  readonly applied: ClawEffortProfile | null;
};

/** The model one call goes to. */
export type EffortTarget = { readonly provider: string; readonly model: string };
