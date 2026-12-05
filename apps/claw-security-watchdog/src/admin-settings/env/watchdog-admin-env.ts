/**
 * The handful of platform-wide env vars this module needs to verify a caller
 * and ask auth-service whether they hold `ADMIN_SECURITY_WATCHDOG_MANAGE`.
 * All three (`JWT_SECRET`, `AUTH_SERVICE_URL`, `INTER_SERVICE_AUTH_TOKEN`)
 * already exist in the root `.env` / `.env.example` — every other service
 * reads the same three for the same reason, so nothing new is added there.
 *
 * Read lazily (like `src/shared/mongo-client.ts` `readMongoUri()`), never at
 * module load, so importing this file in a test that stubs the env first
 * never throws before the test gets to set anything up.
 */

function readRequiredEnv(name: string): string {
  // `name` is always one of this file's own literal constant names below, never
  // attacker/request-derived.
  // eslint-disable-next-line security/detect-object-injection
  const value = process.env[name];
  if (value === undefined || value.trim() === '') {
    throw new Error(`${name} is not set`);
  }
  return value;
}

export function readJwtSecret(): string {
  return readRequiredEnv('JWT_SECRET');
}

export function readAuthServiceUrl(): string {
  // Trim trailing slashes with a linear reverse scan — never a backtracking
  // regex over a value that, however unlikely, originates from configuration
  // rather than user input (same reasoning as shared-entitlements'
  // EntitlementsAdapter constructor).
  const raw = readRequiredEnv('AUTH_SERVICE_URL');
  let end = raw.length;
  while (end > 0 && raw[end - 1] === '/') {
    end -= 1;
  }
  return raw.slice(0, end);
}

export function readInterServiceAuthToken(): string {
  return readRequiredEnv('INTER_SERVICE_AUTH_TOKEN');
}
