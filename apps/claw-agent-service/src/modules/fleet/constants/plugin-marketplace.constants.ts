/**
 * F081 organization plugin marketplace allowlist: what the extension accepts,
 * and what this service accepts on top of it.
 *
 * Source of truth for the format is the extension (apps/claw-coding-agent):
 *  - `src/core/plugin-marketplace-policy.ts`   list shape and null/absent/[] reading
 *  - `src/core/plugin-marketplace.ts`          `marketplaceLocation`, `marketplaceAllowed`
 *  - `src/core/plugin-git-marketplace.ts`      `git+https://host/repo.git#ref`
 *  - `src/core/plugin-git-marketplace.constants.ts`  `GIT_REF_PATTERN`
 */

/** What the extension parses; the service may be stricter, never looser. */
export const PLUGIN_MARKETPLACE_CLIENT_LIMITS = {
  entries: 100,
  entryLength: 2_048,
} as const;

/**
 * What the service accepts on write.
 *
 * Tighter than the client so the field fits the 100 kB default JSON limit of
 * this service at six bytes per character, the worst case of `\uXXXX` escapes
 * (rule 11 item 8): 20 entries of 512 characters is at most 61,440 bytes. No
 * real marketplace address is longer than 512 characters, and an organization
 * names a handful of marketplaces, not dozens.
 */
export const PLUGIN_MARKETPLACE_LIMITS = {
  entries: 20,
  entryLength: 512,
} as const;

/** Express's default JSON body limit, which this service does not override. */
export const SERVICE_JSON_BODY_LIMIT_BYTES = 100 * 1024;
export const WORST_CASE_BYTES_PER_CHARACTER = 6;

export const PLUGIN_MARKETPLACE_HTTPS_PREFIX = 'https://';
export const PLUGIN_MARKETPLACE_GIT_PREFIX = 'git+';
export const PLUGIN_MARKETPLACE_GIT_HTTPS_PREFIX = 'git+https://';

/** The extension's `GIT_REF_PATTERN`: no leading dash, so a ref is never read as a git option. */
export const PLUGIN_MARKETPLACE_GIT_REF_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$/u;
export const PLUGIN_MARKETPLACE_GIT_REF_LOCK_SUFFIX = '.lock';

/** An absolute local folder: POSIX root or a drive letter, as the extension reads it. */
export const PLUGIN_MARKETPLACE_POSIX_FOLDER_PREFIX = '/';
export const PLUGIN_MARKETPLACE_WINDOWS_FOLDER_PATTERN = /^[A-Za-z]:[\\/]/u;

/**
 * The extension strips a trailing run of these before comparing, so the service
 * stores the stripped form. Characters, not a pattern: the extension's
 * `[\\/]+$` backtracks quadratically (3 s for 100,000 separators).
 */
export const PLUGIN_MARKETPLACE_SEPARATORS = '/\\';
export const PLUGIN_MARKETPLACE_FOLDER_SEPARATORS = /[\\/]+/u;
export const PLUGIN_MARKETPLACE_PARENT_SEGMENT = '..';
export const PLUGIN_MARKETPLACE_DRIVE_ONLY_PATTERN = /^[A-Za-z]:$/u;

/**
 * Control characters, invisible formatting characters (zero-width, bidi
 * overrides) and line separators. An administrator reading the list must see
 * exactly what a member's client compares.
 */
export const PLUGIN_MARKETPLACE_HIDDEN_CHARACTERS = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
export const PLUGIN_MARKETPLACE_WHITESPACE = /\s/u;
/** Characters RFC 3986 excludes from an unencoded URL, which a WHATWG parser still tolerates. */
export const PLUGIN_MARKETPLACE_URL_EXCLUDED_CHARACTERS = /[<>"`{}|^]/u;
export const PLUGIN_MARKETPLACE_BACKSLASH = '\\';
/**
 * A hostname as `URL.hostname` reports it (lower case, internationalized names
 * already in punycode): dot-separated non-empty labels of these characters, or
 * an IPv6 literal. A URL parser also tolerates `https://../` and a backtick
 * host; neither is an address.
 */
export const PLUGIN_MARKETPLACE_HOSTNAME_CHARACTERS = /^[a-z0-9_.-]+$/u;
export const PLUGIN_MARKETPLACE_IPV6_HOSTNAME = /^\[[0-9a-f:.]+\]$/u;
export const PLUGIN_MARKETPLACE_HOSTNAME_LABEL_SEPARATOR = '.';

/** Zod issue messages; developer-facing validation codes, not UI copy. */
export const PLUGIN_MARKETPLACE_ISSUES = {
  empty: 'PLUGIN_MARKETPLACE_EMPTY',
  hiddenCharacters: 'PLUGIN_MARKETPLACE_HIDDEN_CHARACTERS',
  unsupportedScheme: 'PLUGIN_MARKETPLACE_UNSUPPORTED_SCHEME',
  invalidUrl: 'PLUGIN_MARKETPLACE_URL_INVALID',
  credentialsInUrl: 'PLUGIN_MARKETPLACE_URL_HAS_CREDENTIALS',
  queryInGitUrl: 'PLUGIN_MARKETPLACE_GIT_URL_HAS_QUERY',
  invalidGitRef: 'PLUGIN_MARKETPLACE_GIT_REF_INVALID',
  invalidFolder: 'PLUGIN_MARKETPLACE_FOLDER_INVALID',
} as const;
