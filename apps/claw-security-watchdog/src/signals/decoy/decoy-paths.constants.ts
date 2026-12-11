/**
 * Bait addresses (ADR-283). Nothing real lives here and nothing on the site links to them, so a
 * request for one was guessed. nginx answers them itself (`infra/nginx/locations.conf`, "Decoy
 * traps"); a test fails when the two lists differ. Never add a real route, and never add one to
 * robots.txt, a sitemap or a page.
 */

/** Answered with a static sign-in form that submits nothing. */
export const DECOY_LOGIN_PATHS: readonly string[] = [
  '/administrator/login',
  '/admin-console/login',
  '/clawai-admin/login',
];

/** Answered 403: looks like a file is there, gives nothing. */
export const DECOY_FILE_PATHS: readonly string[] = [
  '/backup/env.txt',
  '/config/secrets.env',
  '/internal/credentials.txt',
  '/clawai-backup.env',
];
