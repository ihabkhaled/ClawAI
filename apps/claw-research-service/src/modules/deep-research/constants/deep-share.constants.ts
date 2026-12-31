import type { DeepShareStatus } from '../types/deep-share.types';

/** Random bytes in a share token: 256 bits, unguessable. */
export const DEEP_SHARE_TOKEN_BYTES = 32; // invariant(security): guessing a share link must stay impossible

/** Exactly the base64url text of `DEEP_SHARE_TOKEN_BYTES`. Anything else is answered like an unknown link. */
export const DEEP_SHARE_TOKEN_PATTERN = /^[\w-]{43}$/u;

/** Separates this key from every other use of ENCRYPTION_KEY. */
export const DEEP_SHARE_PEPPER_LABEL = 'claw.deep-research.share.v1';

/** The lifetimes an owner can pick, in hours; `null` (no end of its own) is also allowed. */
export const DEEP_SHARE_LIFETIME_HOURS = [2, 3, 12, 168, 720] as const;

export const DEEP_SHARE_CACHE_CONTROL = 'private, no-store';
export const DEEP_SHARE_ROBOTS = 'noindex, nofollow, noarchive, nosnippet';

/** Query values of a source address that may be a credential: they are dropped from the public view. */
export const DEEP_SHARE_PRIVATE_PARAM = /token|key|secret|sig|auth|pass|session|code|credential/iu;

/**
 * A web address written in a report, brackets and all: it ends only at a space, an angle bracket, a quote or a pipe,
 * so no bracket can hide a token behind it. One class, so linear.
 */
export const DEEP_SHARE_REPORT_ADDRESS = /https?:\/\/[^\s<>"'`|]+/giu;
export const DEEP_SHARE_TRAILING_PUNCTUATION = '.,;:!?';
/** A citation in a report: `[3]` or `[3, 4]`. The run inside the brackets is bounded. */
export const DEEP_SHARE_CITATION = /\[([\d\s,]{1,300})\]/gu;

export const DEEP_SHARE_NOT_FOUND_CODE = 'DEEP_SHARE_NOT_FOUND';
export const DEEP_SHARE_NOT_FOUND_MESSAGE_KEY = 'research.deepShare.notFound';

export const DEEP_SHARE_UNAVAILABLE_CODE = 'DEEP_SHARE_UNAVAILABLE';
export const DEEP_SHARE_UNAVAILABLE_MESSAGE_KEY = 'research.deepShare.unavailable';

/** auth-service: which of these accounts is banned, not active or gone. Internal, service token. */
export const DEEP_SHARE_OWNER_CHECK_PATH = '/api/v1/internal/users/blocked';

export const DEEP_SHARE_NOT_SHARED: Omit<DeepShareStatus, 'available'> = {
  active: false,
  createdAt: null,
  expiresAt: null,
};
