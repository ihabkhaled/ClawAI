/** The sealed discovery blob is bound to this id and the server key, so a row cannot be moved to another server. */
export const OAUTH_DISCOVERY_SEAL_PREFIX = 'oauth-discovery:';

// invariant(security): response sizes of public metadata documents, bounded so a hostile server cannot make us buffer more.
export const OAUTH_DISCOVERY_RESPONSE_MAX_BYTES = 65_536;

export const OAUTH_MS_PER_HOUR = 3_600_000;
export const OAUTH_MS_PER_SECOND = 1000;
export const OAUTH_DISCOVERY_CLIENT_NAME = 'ClawAI';
export const OAUTH_WELL_KNOWN_RESOURCE = 'oauth-protected-resource';
export const OAUTH_WELL_KNOWN_SERVER = 'oauth-authorization-server';
export const OAUTH_WELL_KNOWN_OPENID = 'openid-configuration';
export const OAUTH_PKCE_METHOD = 'S256';
// invariant(security): a metadata document cannot make us keep an unbounded scope list.
// Real vendors publish long lists (Atlassian 42, Appwrite 136, Cloudflare 405), so the bound sits well above them.
export const OAUTH_DISCOVERY_SCOPES_MAX = 512;
// invariant(security): an issuer's list describes everything it can grant, not what this server needs. A longer one is
// not asked for; the sign-in then sends no scope and the vendor applies its own default.
export const OAUTH_ISSUER_SCOPES_FALLBACK_MAX = 32;
