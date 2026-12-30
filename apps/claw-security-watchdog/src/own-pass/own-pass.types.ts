/**
 * Types for the signed "it is us" pass.
 *
 * The watchdog raises false alarms for our own work (deploys, backups, server edits, tests).
 * An own-pass is an Ed25519-signed, short-lived statement naming the actor and the scopes the
 * work touches. A pass LABELS an alert as ours; it never hides it. The private key never leaves
 * the signer's machine: this module only ever verifies against public keys.
 */

/** Who the pass was issued by. */
export enum OwnPassActor {
  Owner = 'owner',
  Claude = 'claude',
  ClawaiAgent = 'clawai-agent',
  Codex = 'codex',
  Deploy = 'deploy',
}

/** What surface the signed work touches. */
export enum OwnPassScope {
  Database = 'database',
  Container = 'container',
  Auth = 'auth',
  Web = 'web',
  Server = 'server',
}

/** The signed body of a pass (base64url-encoded JSON, first half of the token). */
export type OwnPassPayload = {
  /** Format version. Only {@link OWN_PASS_VERSION} is accepted. */
  v: number;
  actor: OwnPassActor;
  /** Non-empty, no duplicates. */
  scopes: OwnPassScope[];
  /** Epoch milliseconds. */
  issuedAt: number;
  /** Epoch milliseconds. */
  expiresAt: number;
  /** At least {@link OWN_PASS_MIN_NONCE_CHARS} base64url characters. */
  nonce: string;
};

/** Why a pass was rejected. */
export enum OwnPassRejectionReason {
  Malformed = 'malformed',
  BadSignature = 'bad-signature',
  NotYetValid = 'not-yet-valid',
  Expired = 'expired',
  TooLong = 'too-long',
  /** Signed by a listed key that is past its end date, or whose end date is not acceptable. */
  KeyRetired = 'key-retired',
  Replayed = 'replayed',
  /** A real pass, handed in where its actor or scopes are not allowed. */
  NotAllowedHere = 'not-allowed-here',
}

/** A verified pass. */
export type OwnPassVerificationSuccess = {
  ok: true;
  pass: OwnPassPayload;
};

/** A rejected pass, with the first reason it failed. */
export type OwnPassVerificationFailure = {
  ok: false;
  reason: OwnPassRejectionReason;
};

/** Result of {@link verifyOwnPass}: never throws, never ambiguous. */
export type OwnPassVerificationResult = OwnPassVerificationSuccess | OwnPassVerificationFailure;

/** One trusted public key and the day it stops being trusted. */
export type OwnPassPublicKey = {
  publicKey: string;
  /** ISO date or timestamp, UTC. A pass must end on or before it. */
  validUntil: string;
};

/**
 * Trusted public keys, by actor. A pass is only accepted when it is signed by a key of the actor it
 * names, so one actor's key can never vouch for another actor. Several keys per actor allow
 * rotation without a gap: add the new one, then remove the old one.
 */
export type OwnPassPublicKeys = Partial<Record<OwnPassActor, readonly OwnPassPublicKey[]>>;

/** Everything {@link verifyOwnPass} needs from the caller. */
export type VerifyOwnPassInput = {
  token: string;
  publicKeys: OwnPassPublicKeys;
  /** Epoch milliseconds to judge validity at. */
  nowMs: number;
  /** Reports whether a nonce was already accepted; a used nonce is rejected as `replayed`. */
  isNonceUsed: (nonce: string) => boolean;
};
