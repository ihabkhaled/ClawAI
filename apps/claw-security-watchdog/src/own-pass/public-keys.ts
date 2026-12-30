/**
 * Public keys the watchdog verifies own-pass signatures against, by actor.
 *
 * Empty on purpose: a pass is only accepted once the matching public key is configured here, so
 * shipping this file with nothing in it refuses every pass instead of trusting an unlisted key.
 * Each entry has an end date at most 180 days ahead, so keys are rotated. To rotate, add the new key
 * beside the old one, deploy, then remove the old one (runbook-watchdog-own-work-pass.md).
 *
 * The private keys never leave the signer's machine (`scripts/watchdog/own-pass.mjs`); this file
 * only ever holds public halves, so committing a filled-in version is safe.
 */
import type { OwnPassPublicKeys } from './own-pass.types';

/** No actor is trusted with a pass yet. */
export const OWN_PASS_PUBLIC_KEYS: OwnPassPublicKeys = {};
