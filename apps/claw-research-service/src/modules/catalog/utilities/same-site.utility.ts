/** Whether an address is on the source's own site: its domain or one of its sub-domains (a leading `www.` ignored). */
export function isOnSourceSite(url: string, domain: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./u, '');
    const site = domain.toLowerCase().replace(/^www\./u, '');
    return host === site || host.endsWith(`.${site}`);
  } catch {
    return false;
  }
}
