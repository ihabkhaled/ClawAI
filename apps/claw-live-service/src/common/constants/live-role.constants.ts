import { LiveRole } from '../enums/live-role.enum';

/** Roles that run Live's background work: run reconciler, session reaper, orphan sweeper, consumers. */
export const LIVE_ROLES_RUNNING_LIVE_LOOPS: readonly LiveRole[] = [LiveRole.API, LiveRole.ALL];

/** Roles that run the Highlight engine and the work-volume sweeper. */
export const LIVE_ROLES_RUNNING_HIGHLIGHT_ENGINE: readonly LiveRole[] = [
  LiveRole.HIGHLIGHT_WORKER,
  LiveRole.ALL,
];

/**
 * Roles that hold Highlight's money: they have the auth credential, write the ledger and the spend
 * rows, and sweep abandoned reservations. The highlight worker never does (ADR-237).
 */
export const LIVE_ROLES_HOLDING_HIGHLIGHT_MONEY: readonly LiveRole[] = [LiveRole.API, LiveRole.ALL];

/** Roles that run Highlight publishing: YouTube OAuth, the uploader and the retention sweepers. */
export const LIVE_ROLES_RUNNING_HIGHLIGHT_PUBLISHING: readonly LiveRole[] = [
  LiveRole.API,
  LiveRole.ALL,
];
