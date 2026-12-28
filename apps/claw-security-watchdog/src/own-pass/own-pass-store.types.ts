/**
 * Types for storing accepted passes.
 *
 * Verifying a pass is not the same as accepting it: a pass may be verified many times by
 * accident, but it must be accepted exactly once. The store is the record of acceptance, and
 * the nonce is the key it is recorded under.
 */
import type { OwnPassPayload, OwnPassPublicKeys, OwnPassRejectionReason } from './own-pass.types';

/** One pass the watchdog has accepted, as stored. */
export type StoredPass = {
  /** The pass nonce: unique, so a replayed token cannot be stored twice. */
  nonce: string;
  actor: OwnPassPayload['actor'];
  scopes: OwnPassPayload['scopes'];
  issuedAt: number;
  expiresAt: number;
  /** Caller address the pass was submitted from, normalised. */
  fromAddress: string;
  /** Epoch milliseconds when the watchdog accepted it. */
  acceptedAt: number;
};

/**
 * Where accepted passes live.
 *
 * `insert` is the only write, and it must be atomic per nonce: it rejects with a duplicate-key
 * error when the nonce is already stored. That rejection is what makes two concurrent
 * submissions of one token single-winner without a read-then-write race.
 */
export interface AcceptedPassStore {
  /** Reports whether a nonce was already accepted. */
  isNonceUsed(nonce: string): Promise<boolean>;
  /**
   * Stores an accepted pass. Rejects when the nonce is already present (duplicate key);
   * callers treat that rejection as a replay.
   */
  insert(accepted: StoredPass): Promise<void>;
  /** Accepted passes whose validity window covers `timeMs`. */
  activeAt(timeMs: number): Promise<StoredPass[]>;
  /** Nonces accepted most recently, newest first. */
  recentNonces(limit: number): Promise<string[]>;
}

/** Everything {@link acceptOwnPass} needs from the caller. */
export type AcceptOwnPassInput = {
  token: string;
  /** Address the submission came from, as reported by the caller's transport. */
  fromAddress: string;
  publicKeys: OwnPassPublicKeys;
  /** Epoch milliseconds at which the pass is judged. */
  nowMs: number;
  store: AcceptedPassStore;
};

/** A pass that was verified and recorded. */
export type AcceptOwnPassSuccess = {
  ok: true;
  pass: OwnPassPayload;
};

/** A pass that was not accepted, with the first reason it failed. */
export type AcceptOwnPassFailure = {
  ok: false;
  reason: OwnPassRejectionReason;
};

/** Result of {@link acceptOwnPass}. */
export type AcceptOwnPassResult = AcceptOwnPassSuccess | AcceptOwnPassFailure;
