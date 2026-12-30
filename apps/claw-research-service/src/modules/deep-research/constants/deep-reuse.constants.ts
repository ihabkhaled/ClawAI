// invariant(wire): part of every match key. Raise it when what may be stored or how jobs match changes, so
// every older artifact becomes a miss.
export const DEEP_REUSE_POLICY_VERSION = 1;
/** The provider label of a source another job found. Such a source is never stored again. */
export const DEEP_REUSE_PROVIDER_KIND = 'REUSE';
// invariant(security): a topic naming a person, an address or a secret is never matched with anyone else's.
export const DEEP_REUSE_PRIVATE_TOPIC_PATTERNS: readonly RegExp[] = [
  /[^\s@]@[^\s@]/u,
  /\p{Nd}{7}/u,
  /\b(?:https?:\/\/|www\.)/iu,
];
// invariant(security): a query name like these can grant access, so the address is not public.
export const DEEP_REUSE_ACCESS_PARAM =
  /token|key|sig|auth|sess|^sid$|pass|pwd|code|share|invite|access|secret|ticket|jwt|expires/iu;
// invariant(security): a long mixed run of letters and digits reads like a capability, not a page name.
export const DEEP_REUSE_OPAQUE_RUN = /(?=[A-Za-z_]*\d)(?=\d*[A-Za-z_])[A-Za-z0-9_]{24,}/u;
// invariant(wire): hosts that are not a public site.
export const DEEP_REUSE_LOCAL_HOST = /(?:^localhost|\.local|\.internal|\.lan|\.home\.arpa)\.?$/iu;
// invariant(security): taken out of a topic before the check, so a spaced phone number still reads as one.
export const DEEP_REUSE_NUMBER_SEPARATORS = /[\s().+-]/gu;
export const DEEP_REUSE_MS_PER_HOUR = 3_600_000;
