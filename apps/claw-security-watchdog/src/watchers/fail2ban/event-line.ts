import { isIP } from 'node:net';

export type Fail2banAction = 'ban' | 'unban';

export interface Fail2banLogEvent {
  ts: string;
  jail: string;
  action: Fail2banAction;
  ip: string;
  /** Failures the collector counted for this address in this jail before the ban; 0 when unknown. */
  failures: number;
}

const JAIL_PATTERN = /^[A-Za-z0-9_.-]{1,64}$/;

/**
 * Parses one line of `fail2ban-events.jsonl`. Returns null for anything that is not a well-formed ban or unban
 * (`found` and `restore` lines are valid for the collector but are not news: a restore only replays old bans).
 */
export function parseEventLine(line: string): Fail2banLogEvent | null {
  const trimmed = line.trim();
  if (trimmed === '') return null;
  let value: unknown;
  try {
    value = JSON.parse(trimmed);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const { ts, jail, action, ip, failures } = record;
  if (action !== 'ban' && action !== 'unban') return null;
  if (typeof ts !== 'string' || !Number.isFinite(Date.parse(ts))) return null;
  if (typeof jail !== 'string' || !JAIL_PATTERN.test(jail)) return null;
  if (typeof ip !== 'string' || isIP(ip) === 0) return null;
  const failureCount =
    typeof failures === 'number' && Number.isFinite(failures) && failures > 0
      ? Math.floor(failures)
      : 0;
  return { ts, jail, action, ip, failures: failureCount };
}
