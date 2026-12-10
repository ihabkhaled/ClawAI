import { storedRequestText } from '../../../outcome/http-evidence';
import { setBounded } from '../../bounded-map';
import { readablePath } from '../readable-path';
import type { DetectorFinding, ParsedNginxAccessLine } from '../types';

/** Five typos, or five people behind one office address, are ordinary. Ten in 15 minutes are not. */
const FAILURE_THRESHOLD = 10;
const MEMORY_MS = 15 * 60_000;
const MAX_TRACKED_SOURCES = 5_000;

interface SourceHistory {
  failures: number[];
  signatureAtMs: number | null;
  reportedAtMs: number | null;
}

/** The router ignores case, a trailing slash and encoding, so those variants count too. */
function signInForm(path: string): string {
  return readablePath(path).replace(/\/$/, '');
}

/** A `POST` to one of the sign-in paths (`WATCHDOG_LOGIN_PATHS`). */
export function isLoginRequest(
  line: Pick<ParsedNginxAccessLine, 'method' | 'path'>,
  loginPaths: readonly string[],
): boolean {
  if (line.method !== 'POST') return false;
  const path = signInForm(line.path);
  return loginPaths.some((loginPath) => signInForm(loginPath) === path);
}

/**
 * A source that failed to sign in 10 times, or attacked (see `marksSource`), and THEN signs in. A success
 * does not reset the count (an attacker could sign in to their own account between guesses); only a
 * report does.
 */
export class CredentialAttackDetector {
  private readonly bySource = new Map<string, SourceHistory>();

  constructor(private readonly loginPaths: readonly string[]) {}

  observe(
    line: ParsedNginxAccessLine,
    atMs: number,
    hasAttackSignature: boolean,
  ): DetectorFinding | null {
    const login = isLoginRequest(line, this.loginPaths);
    const failed = login && line.status === 401;
    const succeeded = login && line.status >= 200 && line.status <= 299;
    const known = this.bySource.get(line.remoteAddr);
    if (!failed && !hasAttackSignature && !(succeeded && known)) return null;

    const history: SourceHistory = {
      failures: (known?.failures ?? []).filter((t) => atMs - t < MEMORY_MS),
      signatureAtMs: hasAttackSignature ? atMs : (known?.signatureAtMs ?? null),
      reportedAtMs: known?.reportedAtMs ?? null,
    };
    if (failed) history.failures = [...history.failures, atMs].slice(-FAILURE_THRESHOLD);
    setBounded(this.bySource, line.remoteAddr, history, MAX_TRACKED_SOURCES);
    return succeeded ? this.judgeSuccess(line, history, atMs) : null;
  }

  private judgeSuccess(
    line: ParsedNginxAccessLine,
    history: SourceHistory,
    atMs: number,
  ): DetectorFinding | null {
    const failedLogins = history.failures.length;
    const afterFailures = failedLogins >= FAILURE_THRESHOLD;
    const afterSignature =
      history.signatureAtMs !== null && atMs - history.signatureAtMs < MEMORY_MS;
    if (!afterFailures && !afterSignature) return null;
    if (history.reportedAtMs !== null && atMs - history.reportedAtMs < MEMORY_MS) return null;
    history.reportedAtMs = atMs;
    history.failures = [];
    history.signatureAtMs = null;
    return {
      severity: 'confirmed-threat',
      kind: 'credential-attack-succeeded',
      outcome: 'served',
      source: line.remoteAddr,
      summary: `Sign-in succeeded from "${line.remoteAddr}" right after ${
        afterFailures ? 'repeated failed sign-ins' : 'an attack-signature request'
      }`,
      evidence: {
        status: line.status,
        failedLogins,
        attackSignatureSeen: afterSignature,
        windowMs: MEMORY_MS,
        bytesSent: line.bytesSent,
        method: line.method,
        path: signInForm(line.path),
        outcome: 'served',
        userAgent: storedRequestText(line.userAgent, 300),
      },
    };
  }
}
