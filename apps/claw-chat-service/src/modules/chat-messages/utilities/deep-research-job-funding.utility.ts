import type {
  DeepResearchGrantCheck,
  DeepResearchJobFunding,
} from '../types/deep-research-report-funding.types';

/** Where each issued funding stands. Kept by identity, so nothing that came over the wire can be in it. */
const spent = new WeakMap<DeepResearchJobFunding, boolean>();

/** Turns research-service's grant into the one object the chokepoint accepts. Throws when it is not for this call. */
export function issueJobFunding(
  { grant, ...asked }: DeepResearchGrantCheck,
  /** Chat's own name of the provider, which the call is dispatched under. */
  provider: string,
  now: number = Date.now(),
): DeepResearchJobFunding {
  const expiresAtMs = Date.parse(grant.expiresAt);
  if (
    grant.jobId !== asked.jobId ||
    grant.operationId !== asked.operationId ||
    grant.provider !== asked.provider ||
    grant.model !== asked.model
  ) {
    throw new Error('the grant is for another call');
  }
  if (!(expiresAtMs > now)) {
    throw new Error('the grant ran out');
  }
  const funding: DeepResearchJobFunding = Object.freeze({
    jobId: grant.jobId,
    operationId: grant.operationId,
    provider,
    model: grant.model,
    maxOutputTokens: grant.maxOutputTokens,
    expiresAtMs,
  });
  spent.set(funding, false);
  return funding;
}

/** Uses a funding up for one call. Throws for one that was not issued here, was used, ran out or names another model. */
export function redeemJobFunding(
  funding: DeepResearchJobFunding | undefined,
  provider: string,
  model: string,
  now: number = Date.now(),
): void {
  if (funding === undefined) {
    return;
  }
  if (spent.get(funding) !== false) {
    throw new Error('job funding was not issued for this call or was already used');
  }
  if (funding.provider !== provider || funding.model !== model) {
    throw new Error('job funding is for another model');
  }
  if (funding.expiresAtMs <= now) {
    throw new Error('job funding ran out');
  }
  spent.set(funding, true);
}

/** True for a funding `redeemJobFunding` accepted: the only kind a call may be dispatched on without a user's hold. */
export function isRedeemedJobFunding(funding: DeepResearchJobFunding): boolean {
  return spent.get(funding) === true;
}
