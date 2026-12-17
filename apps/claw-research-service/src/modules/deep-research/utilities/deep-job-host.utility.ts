/** The host part of an address, lower case; the empty string for an address that cannot be parsed. */
export function hostKeyOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}
