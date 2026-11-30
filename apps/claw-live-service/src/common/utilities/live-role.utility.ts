import { AppConfig } from '../../app/config/app.config';
import {
  LIVE_ROLES_HOLDING_HIGHLIGHT_MONEY,
  LIVE_ROLES_RUNNING_HIGHLIGHT_ENGINE,
  LIVE_ROLES_RUNNING_HIGHLIGHT_PUBLISHING,
  LIVE_ROLES_RUNNING_LIVE_LOOPS,
} from '../constants/live-role.constants';
import type { LiveRole } from '../enums/live-role.enum';

export function roleRunsLiveLoops(role: LiveRole): boolean {
  return LIVE_ROLES_RUNNING_LIVE_LOOPS.includes(role);
}

export function roleRunsHighlightEngine(role: LiveRole): boolean {
  return LIVE_ROLES_RUNNING_HIGHLIGHT_ENGINE.includes(role);
}

export function roleRunsHighlightPublishing(role: LiveRole): boolean {
  return LIVE_ROLES_RUNNING_HIGHLIGHT_PUBLISHING.includes(role);
}

export function roleHoldsHighlightMoney(role: LiveRole): boolean {
  return LIVE_ROLES_HOLDING_HIGHLIGHT_MONEY.includes(role);
}

/** For the spend recovery sweep (billing): check it before starting. */
export function currentRoleHoldsHighlightMoney(): boolean {
  return roleHoldsHighlightMoney(AppConfig.get().LIVE_ROLE);
}

/** For Live's run reconciler, session reaper, orphan sweeper and the `user.deleted` consumer. */
export function currentRoleRunsLiveLoops(): boolean {
  return roleRunsLiveLoops(AppConfig.get().LIVE_ROLE);
}

/** For the Highlight engine (WP2) and the work-volume sweeper (WP3): check it before starting. */
export function currentRoleRunsHighlightEngine(): boolean {
  return roleRunsHighlightEngine(AppConfig.get().LIVE_ROLE);
}

/** For Highlight's YouTube uploader and retention sweepers (WP3, WP9): check it before starting. */
export function currentRoleRunsHighlightPublishing(): boolean {
  return roleRunsHighlightPublishing(AppConfig.get().LIVE_ROLE);
}
