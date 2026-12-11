import type {
  SecurityActivityEntry,
  SecurityActivityOrigin,
  SecurityActivityPage,
  SecurityActivityRecord,
} from '../types/security-activity.types';
import type { SessionOrigin } from '../types/session.types';

export function toActivityOrigin(origin: SessionOrigin): SecurityActivityOrigin {
  const { ipAddress, countryCode, userAgent, os, browser } = origin;
  return { ipAddress, countryCode, userAgent, os, browser };
}

function field(value: unknown, name: string): unknown {
  return typeof value === 'object' && value !== null ? Reflect.get(value, name) : undefined;
}

/** The address typed at sign-in, normalised; null when the body holds none. */
export function readSignInEmail(body: unknown): string | null {
  const email = field(body, 'email');
  return typeof email === 'string' && email.trim() !== '' ? email.trim().toLowerCase() : null;
}

/** The access token a refresh answered with, or null. */
export function readIssuedAccessToken(result: unknown): string | null {
  const token = field(field(result, 'tokens'), 'accessToken');
  return typeof token === 'string' ? token : null;
}

/** One stored line is `<number>|<json>`. */
function toEntry(line: unknown): SecurityActivityEntry[] {
  const text = typeof line === 'string' ? line : '';
  const cut = text.indexOf('|');
  const seq = Number(text.slice(0, cut));
  return cut < 1 || !Number.isInteger(seq)
    ? []
    : [{ ...(JSON.parse(text.slice(cut + 1)) as SecurityActivityRecord), seq }];
}

/** The read script answers `[head, lines]`, newest line first. */
export function toActivityPage(reply: unknown): SecurityActivityPage {
  const [head, lines] = Array.isArray(reply) ? (reply as unknown[]) : [];
  if (typeof head !== 'number' || !Array.isArray(lines)) {
    throw new Error('malformed security activity reply');
  }
  return { head, entries: (lines as unknown[]).flatMap(toEntry).reverse() };
}
