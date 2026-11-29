import {
  PLUGIN_MARKETPLACE_ISSUES as ISSUES,
  PLUGIN_MARKETPLACE_BACKSLASH,
  PLUGIN_MARKETPLACE_DRIVE_ONLY_PATTERN,
  PLUGIN_MARKETPLACE_FOLDER_SEPARATORS,
  PLUGIN_MARKETPLACE_GIT_HTTPS_PREFIX,
  PLUGIN_MARKETPLACE_GIT_PREFIX,
  PLUGIN_MARKETPLACE_GIT_REF_LOCK_SUFFIX,
  PLUGIN_MARKETPLACE_GIT_REF_PATTERN,
  PLUGIN_MARKETPLACE_HIDDEN_CHARACTERS,
  PLUGIN_MARKETPLACE_HOSTNAME_CHARACTERS,
  PLUGIN_MARKETPLACE_HOSTNAME_LABEL_SEPARATOR,
  PLUGIN_MARKETPLACE_HTTPS_PREFIX,
  PLUGIN_MARKETPLACE_IPV6_HOSTNAME,
  PLUGIN_MARKETPLACE_PARENT_SEGMENT,
  PLUGIN_MARKETPLACE_POSIX_FOLDER_PREFIX,
  PLUGIN_MARKETPLACE_SEPARATORS,
  PLUGIN_MARKETPLACE_URL_EXCLUDED_CHARACTERS,
  PLUGIN_MARKETPLACE_WHITESPACE,
  PLUGIN_MARKETPLACE_WINDOWS_FOLDER_PATTERN,
} from '../constants/plugin-marketplace.constants';

/**
 * The form the extension compares: trimmed, trailing separators removed
 * (`marketplaceAllowed` in `plugin-marketplace.ts`). Storing this form changes
 * nothing for the client, which normalizes both sides, and it lets two
 * organizations that wrote `https://m.example/` and `https://m.example` agree.
 */
export function normalizeMarketplaceSource(source: string): string {
  const trimmed = source.trim();
  let end = trimmed.length;
  while (end > 0 && PLUGIN_MARKETPLACE_SEPARATORS.includes(trimmed.charAt(end - 1))) end -= 1;
  return trimmed.slice(0, end);
}

/** An IPv6 literal, or dot-separated labels that are all non-empty (one trailing dot is the root). */
function plausibleHostname(hostname: string): boolean {
  if (PLUGIN_MARKETPLACE_IPV6_HOSTNAME.test(hostname)) return true;
  if (!PLUGIN_MARKETPLACE_HOSTNAME_CHARACTERS.test(hostname)) return false;
  const separator = PLUGIN_MARKETPLACE_HOSTNAME_LABEL_SEPARATOR;
  const labels = (hostname.endsWith(separator) ? hostname.slice(0, -1) : hostname).split(separator);
  return labels.every((label) => label !== '');
}

/** A URL as written, with none of the characters that make two readers disagree about it. */
function readableUrl(url: string): URL | undefined {
  if (PLUGIN_MARKETPLACE_WHITESPACE.test(url)) return undefined;
  if (PLUGIN_MARKETPLACE_URL_EXCLUDED_CHARACTERS.test(url)) return undefined;
  // A backslash is a path separator to a URL parser and a literal to a human:
  // `https://trusted.example\@evil.example` must not look like the first host.
  if (url.includes(PLUGIN_MARKETPLACE_BACKSLASH)) return undefined;
  if (!URL.canParse(url)) return undefined;
  const parsed = new URL(url);
  return plausibleHostname(parsed.hostname) ? parsed : undefined;
}

function hasCredentials(url: URL): boolean {
  return url.username !== '' || url.password !== '';
}

function httpsProblem(source: string): string | undefined {
  const url = readableUrl(source);
  if (url === undefined) return ISSUES.invalidUrl;
  // A credential in a policy is a credential every member receives.
  return hasCredentials(url) ? ISSUES.credentialsInUrl : undefined;
}

function validGitRef(ref: string): boolean {
  return (
    PLUGIN_MARKETPLACE_GIT_REF_PATTERN.test(ref) &&
    !ref.includes(PLUGIN_MARKETPLACE_PARENT_SEGMENT) &&
    !ref.endsWith(PLUGIN_MARKETPLACE_GIT_REF_LOCK_SUFFIX)
  );
}

/** `git+https://host/repo.git#ref`, as `gitMarketplaceLocation` reads it. */
function gitProblem(source: string): string | undefined {
  if (!source.startsWith(PLUGIN_MARKETPLACE_GIT_HTTPS_PREFIX)) return ISSUES.unsupportedScheme;
  const withoutPrefix = source.slice(PLUGIN_MARKETPLACE_GIT_PREFIX.length);
  const hashAt = withoutPrefix.indexOf('#');
  const address = hashAt === -1 ? withoutPrefix : withoutPrefix.slice(0, hashAt);
  const url = readableUrl(address);
  if (url === undefined) return ISSUES.invalidUrl;
  if (hasCredentials(url)) return ISSUES.credentialsInUrl;
  if (url.search !== '') return ISSUES.queryInGitUrl;
  if (hashAt === -1) return undefined;
  return validGitRef(withoutPrefix.slice(hashAt + 1)) ? undefined : ISSUES.invalidGitRef;
}

function isAbsoluteFolder(source: string): boolean {
  return (
    source.startsWith(PLUGIN_MARKETPLACE_POSIX_FOLDER_PREFIX) ||
    PLUGIN_MARKETPLACE_WINDOWS_FOLDER_PATTERN.test(source)
  );
}

/**
 * A folder must name something below the root: `/` and `C:\` would allow every
 * marketplace on the machine, which is an allowlist in name only. A `..`
 * segment is refused so a reviewer reads the real location. Normalizing must
 * be a fixpoint (`/ /` becomes `/ `, which the extension would trim again), or
 * the stored entry would stand for a different folder than the one validated.
 */
function folderProblem(source: string): string | undefined {
  if (source === '' || PLUGIN_MARKETPLACE_DRIVE_ONLY_PATTERN.test(source)) {
    return ISSUES.invalidFolder;
  }
  if (normalizeMarketplaceSource(source) !== source) return ISSUES.invalidFolder;
  const segments = source.split(PLUGIN_MARKETPLACE_FOLDER_SEPARATORS);
  return segments.includes(PLUGIN_MARKETPLACE_PARENT_SEGMENT) ? ISSUES.invalidFolder : undefined;
}

/**
 * Why a source cannot be an allowlist entry, or `undefined` when it can.
 *
 * Accepts only forms the extension's `marketplaceLocation` can resolve:
 * `https://…`, `git+https://…#ref` and an absolute folder. `http`, `file`,
 * `javascript`, `data`, a relative path and a UNC share are sources the client
 * would reject, so an entry for one could only be a typo. It is stricter than
 * the client where an entry would be unsafe in a shared policy (a credential, a
 * filesystem root, `..`, hidden characters). The check runs on the normalized
 * form, which is the form that is stored.
 */
export function marketplaceSourceProblem(source: string): string | undefined {
  const normalized = normalizeMarketplaceSource(source);
  if (source.trim() === '') return ISSUES.empty;
  if (PLUGIN_MARKETPLACE_HIDDEN_CHARACTERS.test(normalized)) return ISSUES.hiddenCharacters;
  if (normalized.startsWith(PLUGIN_MARKETPLACE_GIT_PREFIX)) return gitProblem(normalized);
  if (normalized.startsWith(PLUGIN_MARKETPLACE_HTTPS_PREFIX)) return httpsProblem(normalized);
  if (isAbsoluteFolder(source.trim())) return folderProblem(normalized);
  return ISSUES.unsupportedScheme;
}

/**
 * The normalized list with repeats removed, first spelling kept. Two entries
 * the client would compare as equal are one entry, so a repeat cannot pad the
 * list or hide behind a trailing slash.
 */
export function dedupeMarketplaceSources(sources: readonly string[]): string[] {
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const source of sources) {
    const normalized = normalizeMarketplaceSource(source);
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    unique.push(normalized);
  }
  return unique;
}
