/**
 * A certificate fingerprint in the one spelling it is compared in. People paste
 * what their identity provider or `openssl x509 -fingerprint -sha256` shows
 * (`AB:CD:…`), so colons, spaces and capitals mean nothing.
 */
export function normalizeFingerprint(value: string): string {
  return value.replaceAll(/[\s:]/g, '').toLowerCase();
}
