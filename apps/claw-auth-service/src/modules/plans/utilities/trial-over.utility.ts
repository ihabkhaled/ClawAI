import { type ActiveTrialState } from '../types/plans.types';

/** The one rule for "this account's trial is over", read by entitlements and by the credit reserve. */
export function isTrialOver(trial: ActiveTrialState | null | undefined, now: Date): boolean {
  return trial?.isTrial === true && trial.expiresAt !== null && now >= trial.expiresAt;
}
