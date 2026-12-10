import { toHttpEvidence } from '../../../outcome/http-evidence';
import { setBounded } from '../../bounded-map';
import type { DetectorFinding, ParsedNginxAccessLine } from '../types';
import { isLoginRequest } from './credential-attack.detector';

const FLOOD_THRESHOLD = 50;
const FLOOD_WINDOW_MS = 15 * 60_000;
const REPEAT_MS = 60 * 60_000;
const MAX_TRACKED_SOURCES = 5_000;

interface Attempts {
  times: number[];
  reportedAtMs: number | null;
}

/**
 * Password guessing that never gets in: 50 refused (401) or rate-limited (429) sign-ins from one address
 * within 15 minutes, reported once an hour. The nginx watcher's error-rate check only sees the fast kind
 * (20 requests a minute) and does not say they were sign-ins.
 */
export class LoginFloodDetector {
  private readonly bySource = new Map<string, Attempts>();

  constructor(private readonly loginPaths: readonly string[]) {}

  observe(line: ParsedNginxAccessLine, atMs: number): DetectorFinding | null {
    if (line.status !== 401 && line.status !== 429) return null;
    if (!isLoginRequest(line, this.loginPaths)) return null;
    const known = this.bySource.get(line.remoteAddr);
    const times = [...(known?.times ?? []).filter((t) => atMs - t < FLOOD_WINDOW_MS), atMs].slice(
      -FLOOD_THRESHOLD,
    );
    const reportedAtMs = known?.reportedAtMs ?? null;
    const report =
      times.length >= FLOOD_THRESHOLD &&
      (reportedAtMs === null || atMs - reportedAtMs >= REPEAT_MS);
    setBounded(
      this.bySource,
      line.remoteAddr,
      { times, reportedAtMs: report ? atMs : reportedAtMs },
      MAX_TRACKED_SOURCES,
    );
    if (!report) return null;
    const evidence = toHttpEvidence(line);
    return {
      severity: 'suspicious',
      kind: 'login-failure-flood',
      outcome: evidence.outcome,
      source: line.remoteAddr,
      summary: `${FLOOD_THRESHOLD} failed or rate-limited sign-ins from "${line.remoteAddr}" within 15 minutes`,
      evidence: { ...evidence, count: FLOOD_THRESHOLD, windowMs: FLOOD_WINDOW_MS },
    };
  }
}
