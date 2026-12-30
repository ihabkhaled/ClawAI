/**
 * Limits for the signed own-pass. Each numeric limit exists to bound work an unauthenticated
 * caller can make this process do, or to keep a leaked pass useful for as short a time as
 * possible; the reasons are spelled out next to each value.
 */
import { OwnPassActor, OwnPassScope } from './own-pass.types';

/** Only version 1 of the payload format is accepted. */
export const OWN_PASS_VERSION = 1;

/**
 * Longest lifetime a pass may claim.
 * invariant(security): a pass naming us as the cause of a suspicious action must not outlive the
 * work it justifies; 2 hours covers the longest runbook (a prod deploy plus its checks) and
 * bounds the window in which a stolen pass can be replayed. Passes are not renewable in place.
 */
export const OWN_PASS_MAX_LIFETIME_MS = 2 * 60 * 60 * 1000;

/**
 * Allowed clock difference between signer and watchdog.
 * invariant(security): clocks on two machines drift; 60s absorbs that without letting a pass be
 * used noticeably before it is issued. Larger values would widen the replay window for free.
 */
export const OWN_PASS_CLOCK_SKEW_MS = 60 * 1000;

/**
 * How far ahead a trusted key's end date may lie when a pass is signed with it.
 * invariant(security): keys must be rotated. A key listed with a later end date is refused until the
 * date is within this range, so a key cannot be trusted for ever by writing a far-away date.
 */
export const OWN_PASS_MAX_KEY_LIFETIME_MS = 180 * 24 * 60 * 60 * 1000;

/**
 * Reject tokens longer than this before any base64 decoding or signature work.
 * invariant(security): an unauthenticated caller can post a token of any size; capping it keeps
 * the cost of a rejected request bounded (the real token is ~400 characters).
 */
export const OWN_PASS_MAX_TOKEN_CHARS = 2048;

/**
 * Shortest accepted nonce, in base64url characters.
 * invariant(security): 16 base64url characters carry 96 bits of entropy, so two independently
 * generated nonces cannot collide in practice and the replay set cannot be guessed.
 */
export const OWN_PASS_MIN_NONCE_CHARS = 16;

/** Nonce characters accepted: base64url only. */
export const OWN_PASS_NONCE_PATTERN = /^[A-Za-z0-9_-]+$/;

/** Separator between the encoded payload and the encoded signature. */
export const OWN_PASS_TOKEN_SEPARATOR = '.';

/** Number of parts a well-formed token has: payload and signature. */
export const OWN_PASS_TOKEN_PARTS = 2;

/** Every actor a pass may name. */
export const OWN_PASS_ACTORS: readonly OwnPassActor[] = [
  OwnPassActor.Owner,
  OwnPassActor.Claude,
  OwnPassActor.ClawaiAgent,
  OwnPassActor.Codex,
  OwnPassActor.Deploy,
];

/** Every scope a pass may claim. */
export const OWN_PASS_SCOPES: readonly OwnPassScope[] = [
  OwnPassScope.Database,
  OwnPassScope.Container,
  OwnPassScope.Auth,
  OwnPassScope.Web,
  OwnPassScope.Server,
];

/**
 * What a pass handed in on the server itself may cover.
 * invariant(security): no caller address exists there, so scopes that need one are left out.
 */
export const HOST_SUBMIT_SCOPES: readonly OwnPassScope[] = [
  OwnPassScope.Database,
  OwnPassScope.Container,
  OwnPassScope.Server,
];

/** Stored as the address of such a pass: the unspecified address, which no event comes from. */
export const HOST_SUBMIT_ADDRESS = '::';

/** Default directory for signer key material on the signer's machine. */
export const OWN_PASS_KEY_DIRECTORY = '.clawai';

/** File mode a private key file is created with: owner read/write only. */
export const OWN_PASS_PRIVATE_KEY_MODE = 0o600;
