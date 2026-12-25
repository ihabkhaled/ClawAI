import { PLAN_SLUG_FREE } from '@claw/shared-constants';
import { type UserEntitlements } from '@claw/shared-entitlements';

/**
 * Filmed video is a paid-plan feature: Free, and an account with no plan at all, never films, also with bought
 * credit and whether or not credit is charged. No plan gate can say "drawn only" (Free has the media feature, for pictures), so the rule is the plan
 * itself. One place, read by the single clip and by the video project.
 */
export function isFilmedVideoBlocked(ent: UserEntitlements): boolean {
  return !ent.isAdmin && (!ent.plan || ent.plan.slug === PLAN_SLUG_FREE);
}
