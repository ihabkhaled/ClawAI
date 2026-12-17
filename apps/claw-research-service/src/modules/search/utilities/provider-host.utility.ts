const PRIVATE_V4 = [
  /^10\./,
  /^127\./,
  /^169\.254\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^0\./,
];
const PRIVATE_NAME = /(^localhost$|\.localhost$|\.local$|\.internal$|^metadata$)/;

/** The lower-case host of an address, or null when it is not a URL. */
export function hostnameOf(address: string): string | null {
  try {
    return new URL(address).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** True for a host that is, by its spelling alone, loopback, link-local (cloud metadata), private or an internal name. */
export function isPrivateHostName(host: string): boolean {
  const bare = host.replaceAll(/^\[|\]$/g, '');
  return (
    PRIVATE_NAME.test(bare) ||
    PRIVATE_V4.some((pattern) => pattern.test(bare)) ||
    bare === '::1' ||
    /^f[cd][0-9a-f]{2}:/.test(bare) ||
    /^fe80:/.test(bare) ||
    bare.startsWith('::ffff:')
  );
}

/** An override address for a template row: https, the template's own host, never a private or metadata host. */
export function isSameVendorHttpsAddress(address: string, templateAddress: string): boolean {
  try {
    const url = new URL(address);
    const host = url.hostname.toLowerCase();
    return (
      url.protocol === 'https:' &&
      url.username === '' &&
      url.password === '' &&
      !isPrivateHostName(host) &&
      host === hostnameOf(templateAddress)
    );
  } catch {
    return false;
  }
}
