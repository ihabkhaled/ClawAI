/**
 * Accepts a pass handed over on the server itself, for unattended work (deploys, backups) that has
 * no signed-in admin (ADR-336). There is no network route to this: it is run with `docker exec`, so
 * the caller already needs docker on the host. It is narrower than the admin route on purpose: only
 * the `deploy` actor, and only scopes that do not depend on a caller's address.
 */
import { verifyOwnPass } from './own-pass';
import { acceptOwnPass } from './own-pass-store';
import type { AcceptOwnPassResult, AcceptedPassStore } from './own-pass-store.types';
import { HOST_SUBMIT_ADDRESS, HOST_SUBMIT_SCOPES } from './own-pass.constants';
import { OwnPassActor, OwnPassRejectionReason, type OwnPassPublicKeys } from './own-pass.types';

export async function acceptHostPass(input: {
  token: string;
  publicKeys: OwnPassPublicKeys;
  nowMs: number;
  store: AcceptedPassStore;
}): Promise<AcceptOwnPassResult> {
  // Checked before anything is stored, so a pass meant for the admin route is not used up here.
  const checked = verifyOwnPass({
    token: input.token,
    publicKeys: input.publicKeys,
    nowMs: input.nowMs,
    isNonceUsed: () => false,
  });
  if (!checked.ok) return { ok: false, reason: checked.reason };
  const { actor, scopes } = checked.pass;
  if (actor !== OwnPassActor.Deploy || !scopes.every((s) => HOST_SUBMIT_SCOPES.includes(s))) {
    return { ok: false, reason: OwnPassRejectionReason.NotAllowedHere };
  }
  return acceptOwnPass({ ...input, fromAddress: HOST_SUBMIT_ADDRESS });
}
