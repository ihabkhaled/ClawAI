import { type EntitlementsAdapter, EntitlementsRequestError } from './entitlements-adapter';

/**
 * The trial check chat uses: auth-service refuses the enforced entitlements read for an account
 * whose trial is over or was never granted (administrators pass). Answers that refusal, or null.
 * Any other failure is thrown: the caller says what an unreachable account service means.
 * For NEW work only; what runs or is saved is never asked.
 */
export async function findTrialRefusal(
  entitlements: EntitlementsAdapter,
  userId: string,
  options?: { creditPays?: boolean },
): Promise<EntitlementsRequestError | null> {
  try {
    await (options === undefined
      ? entitlements.getEntitlements(userId)
      : entitlements.getEntitlements(userId, options));
    return null;
  } catch (error: unknown) {
    if (error instanceof EntitlementsRequestError) return error;
    throw error;
  }
}
