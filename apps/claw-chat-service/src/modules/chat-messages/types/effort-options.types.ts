import type { ClawEffortProfile } from '@claw/shared-types';

/** What the effort picker offers: nothing while the switch is off, else the levels that can be selected. */
export type EffortOptions = {
  readonly enabled: boolean;
  readonly levels: readonly ClawEffortProfile[];
};
