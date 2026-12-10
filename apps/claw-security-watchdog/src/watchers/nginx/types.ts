/** Shared types for the nginx watcher. Pure data — no I/O here. */
import type { AttackOutcome } from '../../outcome/attack-outcome.constants';

/** One finding this watcher produced, before it is wrapped into a `WatchdogEvent`. */
export interface NginxFinding {
  severity: 'info' | 'suspicious' | 'confirmed-threat';
  /** Short identifier for the kind of anomaly, e.g. 'config-drift', 'traffic-spike'. */
  kind: string;
  /** Source identity the finding is about (a file path, an IP address, a container name, ...). */
  source: string;
  summary: string;
  evidence: Record<string, unknown>;
  /** Findings about requests: what the server answered. */
  outcome?: AttackOutcome;
  /** Whether the address had signed in or reached an admin route before. */
  priorSuccess?: { signedInAt: string | null; adminAccessAt: string | null };
}

export interface CommandResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

/**
 * Everything that shells out in this watcher (reading the running container's config) takes one
 * of these instead of calling `child_process` directly, so the detection logic can be
 * unit-tested with fake data and never touches a real shell in tests.
 */
export type CommandRunner = (command: string, args: readonly string[]) => Promise<CommandResult>;

/**
 * Fields parsed out of an nginx `claw_edge`/`combined`-style access log line. Mirrors
 * `ParsedNginxAccessLine` in `../log/types.ts` (both watchers read the same on-disk format,
 * documented in `docs/08-runtime-devops/nginx-reference.md`); kept as this watcher's own type so
 * the two subsystems stay independently landable.
 */
export interface ParsedNginxAccessLine {
  time: Date | null;
  remoteAddr: string;
  method: string;
  path: string;
  protocol: string;
  status: number;
  bytesSent: number;
  referer: string;
  userAgent: string;
  raw: string;
}
