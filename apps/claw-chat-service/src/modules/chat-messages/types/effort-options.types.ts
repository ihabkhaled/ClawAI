import type { ClawEffortProfile } from '@claw/shared-types';

/** What the effort picker offers: nothing while the switch is off, else the levels that can be selected. */
export type EffortOptions = {
  readonly enabled: boolean;
  readonly levels: readonly ClawEffortProfile[];
  /** With one model picked: the level each pick really sends to it; null = none is sent. */
  readonly applied?: Partial<Record<ClawEffortProfile, ClawEffortProfile | null>>;
  /** With one model picked: the level sent when nothing is picked; null = none is sent. */
  readonly defaultLevel?: ClawEffortProfile | null;
};
