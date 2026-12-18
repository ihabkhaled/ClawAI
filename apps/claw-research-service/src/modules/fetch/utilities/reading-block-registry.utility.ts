/**
 * The domains an administrator blocked from all reading (removal requests), as this process last loaded them.
 * `evaluateDomainPolicy` adds them to every blocklist it evaluates, so the one function every reader goes through
 * (page fetches, media downloads, search results) refuses them: no reader can forget to ask. The catalogue module keeps
 * the list fresh from the database; a process that has not loaded it yet refuses nothing extra.
 */
let blockedDomains: readonly string[] = [];

export function setAdminBlockedDomains(domains: readonly string[]): void {
  blockedDomains = [...domains];
}

/** Each blocked domain as two patterns: the domain itself and every subdomain of it. */
export function adminBlockedPatterns(): readonly string[] {
  return blockedDomains.flatMap((domain) => [domain, `*.${domain}`]);
}
