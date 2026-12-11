import { maskSecretShapes } from '../signals/secrets/secret-shapes';

/** Removes credential-shaped text from anything that leaves the service in an export file. */
export const REDACTED = '[REDACTED]';
const MAX_DEPTH = 8;

/** `name=value`: the name is bounded, so the scan stays linear on hostile input. */
const ASSIGNMENT = /([A-Za-z0-9_.%-]{1,64})=([^&#\s"';,]+)/g;
const SENSITIVE_PARAM = /token|secret|passw(?:or)?d|apikey|(?:^|[_.-])(?:key|code|state)$/;
const SENSITIVE_PROPERTY = /authorization|cookie|passw(?:or)?d|secret|token|api[_-]?key/i;
const AUTH_HEADER =
  /\b(authorization|x-api-key|x-service-token|set-cookie|cookie)(["']?\s{0,4}[:=]\s{0,4}["']?)[^\r\n"']+/gi;
const AUTH_SCHEME = /\b(bearer|basic)(\s{1,4})[A-Za-z0-9._~+/=-]{8,}/gi;
const JWT = /\beyJ[A-Za-z0-9_-]{5,2048}\.[A-Za-z0-9_-]{2,4096}\.[A-Za-z0-9_-]{0,1024}/g;
const URL_PASSWORD = /(:\/\/[^\s/:@"']{0,128}:)[^\s/@"']{1,256}@/g;

function decodedName(name: string): string {
  try {
    return decodeURIComponent(name).toLowerCase();
  } catch {
    return name.toLowerCase();
  }
}

export function redactText(text: string): string {
  // Our own key shapes first (ADR-283): one standing alone in a path has no name to give it away.
  return maskSecretShapes(text, REDACTED)
    .replace(AUTH_HEADER, `$1$2${REDACTED}`)
    .replace(AUTH_SCHEME, `$1$2${REDACTED}`)
    .replace(JWT, REDACTED)
    .replace(URL_PASSWORD, `$1${REDACTED}@`)
    .replace(ASSIGNMENT, (whole: string, name: string) =>
      SENSITIVE_PARAM.test(decodedName(name)) ? `${name}=${REDACTED}` : whole,
    );
}

/** Deep copy with every string redacted and every credential-named property blanked. Dates become ISO text. */
export function redactValue(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return redactText(value);
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  if (typeof value !== 'object' || value === null) return value;
  if (depth >= MAX_DEPTH) return '[TRUNCATED]';
  if (Array.isArray(value)) return value.map((item) => redactValue(item, depth + 1));
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      redactText(key),
      SENSITIVE_PROPERTY.test(key) && (typeof item === 'string' || typeof item === 'number')
        ? REDACTED
        : redactValue(item, depth + 1),
    ]),
  );
}
