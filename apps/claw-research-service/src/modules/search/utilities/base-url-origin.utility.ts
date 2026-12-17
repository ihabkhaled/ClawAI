/** Scheme, host and port of a base URL, or a marker holding the text itself when it is not a URL (so it never equals a real origin). */
export function originOf(baseUrl: string | undefined): string {
  try {
    return new URL(baseUrl ?? '').origin;
  } catch {
    return `invalid:${baseUrl ?? ''}`;
  }
}
