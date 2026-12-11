import type { LogWatcherConfig } from '../config';
import type { DetectorFinding, ParsedOsAuthLine } from '../types';

export type HostAuthConfig = Pick<
  LogWatcherConfig,
  | 'authAllowedSshUsers'
  | 'authAllowedSudoUsers'
  | 'authDedupeWindowMs'
  | 'authSudoFailureThreshold'
  | 'authSudoFailureWindowMs'
  | 'authLearnWindowMs'
  | 'authMaxKnownSources'
>;

/** What one auth line produced: an optional finding, and an ssh `user@source` key to persist when it was newly learned. */
export interface HostAuthObservation {
  finding: DetectorFinding | null;
  learnedKey: string | null;
}

const NONE: HostAuthObservation = { finding: null, learnedKey: null };

const SHELL_NAMES: ReadonlySet<string> = new Set([
  'sh',
  'bash',
  'dash',
  'zsh',
  'fish',
  'ksh',
  'csh',
  'tcsh',
  'su',
]);

/** Programs that cannot change a file they are given. Full system path only: `/tmp/cat` is not `cat`. */
const FILE_READERS = /^(?:\/usr)?\/bin\/(?:cat|grep|head|ls|sha256sum|stat|tail|wc)$/;

const MAX_DEDUPE_ENTRIES = 1_000;
/** Protected counters may exceed the cap, but never by more than this factor. */
const HARD_CAP_FACTOR = 5;

function baseName(command: string): string {
  const parts = command.split('/');
  return parts[parts.length - 1] ?? command;
}

/**
 * Detectors over the OS auth log beyond the auth-failure burst: ssh logins (new source, root, unexpected
 * user), sudo/su to root, sudoers edits, account/group/password changes, sudo failure bursts and cron edits.
 *
 * An ordinary sudo COMMAND by an allowed user is NOT an event, it only bumps `counters.sudoCommands`.
 * One event per distinct (kind, user, source) per dedupe window. Evidence never carries a sudo argument
 * past the first token, a password or the raw line.
 */
export class HostAuthDetector {
  readonly counters = { sudoCommands: 0, sshLogins: 0, sudoSessions: 0 };
  private knownSources = new Set<string>();
  private learningUntilMs = 0;
  private readonly lastEmitted = new Map<string, number>();
  private readonly sudoFailures = new Map<string, number[]>();

  constructor(private readonly config: HostAuthConfig) {}

  /**
   * Seeds the ssh baseline. `null` means nothing was ever persisted (first run): new sources of allowed
   * users are then learned silently until `nowMs + authLearnWindowMs`. A persisted baseline never learns silently.
   */
  seed(known: ReadonlySet<string> | null, nowMs: number): void {
    this.knownSources = new Set(known ?? []);
    this.learningUntilMs = known === null ? nowMs + this.config.authLearnWindowMs : 0;
  }

  observe(parsed: ParsedOsAuthLine, atMs: number): HostAuthObservation {
    switch (parsed.event) {
      case 'auth-success':
        return this.observeSshLogin(parsed, atMs);
      case 'sudo-command':
        return this.observeSudoCommand(parsed, atMs);
      case 'sudo-failure':
        return this.observeSudoFailure(parsed, atMs);
      case 'root-session':
        return this.observeRootSession(parsed, atMs);
      case 'su-root':
        return this.emit(
          parsed,
          atMs,
          'suspicious',
          'auth-su-root',
          `su to root by "${parsed.user ?? 'unknown'}"`,
        );
      case 'account-change':
        return this.observeAccountChange(parsed, atMs);
      case 'cron-edit':
        return this.emit(
          parsed,
          atMs,
          'suspicious',
          'auth-cron-edit',
          `Crontab ${(parsed.target ?? 'edited').toLowerCase()} for "${parsed.user ?? 'unknown'}"`,
        );
      default:
        return NONE;
    }
  }

  private observeSshLogin(parsed: ParsedOsAuthLine, atMs: number): HostAuthObservation {
    this.counters.sshLogins += 1;
    const user = parsed.user ?? 'unknown';
    const sourceIp = parsed.sourceIp ?? 'unknown';
    if (user === 'root') {
      return this.emit(
        parsed,
        atMs,
        'confirmed-threat',
        'auth-compromise-ssh-root',
        `ssh login as root from "${sourceIp}"`,
      );
    }
    if (
      this.config.authAllowedSshUsers.length > 0 &&
      !this.config.authAllowedSshUsers.includes(user)
    ) {
      return this.emit(
        parsed,
        atMs,
        'confirmed-threat',
        'auth-compromise-ssh-user',
        `ssh login by non-allowed user "${user}" from "${sourceIp}"`,
      );
    }
    const key = `${user}@${sourceIp}`;
    if (this.knownSources.has(key)) return NONE;
    this.rememberSource(key);
    if (atMs <= this.learningUntilMs) return { finding: null, learnedKey: key };
    const observation = this.emit(
      parsed,
      atMs,
      'suspicious',
      'auth-ssh-new-source',
      `First ssh login of "${user}" from "${sourceIp}"`,
    );
    return { finding: observation.finding, learnedKey: key };
  }

  private rememberSource(key: string): void {
    this.knownSources.add(key);
    while (this.knownSources.size > this.config.authMaxKnownSources) {
      const oldest = this.knownSources.values().next();
      if (oldest.done) break;
      this.knownSources.delete(oldest.value);
    }
  }

  private observeSudoCommand(parsed: ParsedOsAuthLine, atMs: number): HostAuthObservation {
    this.counters.sudoCommands += 1;
    const user = parsed.user ?? 'unknown';
    const command = parsed.command ?? '';
    const name = baseName(command);
    // A line with a repeated field may carry forged text: never let it narrow a check, only add to it.
    const ambiguous = parsed.ambiguous === true;
    const evidence = { command, ambiguous };
    // `sudo LD_PRELOAD=... cat` runs the caller's code as root, so a changed environment is never "just reading".
    const onlyReads =
      !ambiguous && parsed.changesEnvironment !== true && FILE_READERS.test(command);
    if (
      (parsed.touchesSudoers === true && !onlyReads) ||
      name === 'visudo' ||
      name === 'sudoedit'
    ) {
      return this.emit(
        parsed,
        atMs,
        'confirmed-threat',
        'auth-sudoers-edit',
        `sudoers edited through sudo by "${user}"`,
        evidence,
      );
    }
    const namesToCheck = ambiguous ? [name, ...(parsed.allCommands ?? []).map(baseName)] : [name];
    if (
      namesToCheck.some((n) => SHELL_NAMES.has(n)) &&
      (ambiguous || (parsed.runAs ?? 'root') === 'root')
    ) {
      return this.emit(
        parsed,
        atMs,
        'suspicious',
        'auth-sudo-root-shell',
        `"${user}" opened a root shell through sudo`,
        evidence,
      );
    }
    if (ambiguous) {
      return this.emit(
        parsed,
        atMs,
        'suspicious',
        'auth-sudo-ambiguous-line',
        `sudo line of "${user}" repeats a COMMAND= or USER= field, possible forged log text`,
        evidence,
      );
    }
    if (!this.config.authAllowedSudoUsers.includes(user)) {
      return this.emit(
        parsed,
        atMs,
        'suspicious',
        'auth-sudo-unexpected-user',
        `sudo used by "${user}", who is not in the allowed list`,
        evidence,
      );
    }
    return NONE;
  }

  private observeSudoFailure(parsed: ParsedOsAuthLine, atMs: number): HostAuthObservation {
    const user = parsed.user ?? 'unknown';
    const windowStart = atMs - this.config.authSudoFailureWindowMs;
    const recent = (this.sudoFailures.get(user) ?? []).filter((t) => t >= windowStart);
    for (let i = 0; i < (parsed.failureCount ?? 1); i += 1) recent.push(atMs);
    this.sudoFailures.set(user, recent);
    this.evictSudoFailures(windowStart);
    if (recent.length < this.config.authSudoFailureThreshold) return NONE;
    return this.emit(
      parsed,
      atMs,
      'suspicious',
      'auth-sudo-failure-burst',
      `${recent.length} sudo authentication failures by "${user}" within ${this.config.authSudoFailureWindowMs}ms`,
      { failures: recent.length, windowMs: this.config.authSudoFailureWindowMs },
    );
  }

  private observeRootSession(parsed: ParsedOsAuthLine, atMs: number): HostAuthObservation {
    this.counters.sudoSessions += 1;
    const invoker = parsed.user ?? 'unknown';
    if (invoker === 'root' || this.config.authAllowedSudoUsers.includes(invoker)) return NONE;
    return this.emit(
      parsed,
      atMs,
      'suspicious',
      'auth-root-session-unexpected',
      `A root session was opened by "${invoker}", who is not in the allowed list`,
    );
  }

  private observeAccountChange(parsed: ParsedOsAuthLine, atMs: number): HostAuthObservation {
    const target = parsed.target ?? 'unknown';
    const action = parsed.accountAction ?? 'user-modified';
    const kinds: Record<string, string> = {
      'new-user': 'auth-new-user',
      'new-group': 'auth-new-group',
      'user-modified': 'auth-user-modified',
      'group-modified': 'auth-group-modified',
      'user-deleted': 'auth-user-deleted',
      'password-changed': 'auth-password-changed',
      'shell-changed': 'auth-shell-changed',
    };
    // `action` is a closed union produced by the parser, never raw input.
    // eslint-disable-next-line security/detect-object-injection
    const kind = kinds[action] ?? 'auth-user-modified';
    return this.emit(
      parsed,
      atMs,
      'suspicious',
      kind,
      `${action} "${target}" through ${parsed.programName} on ${parsed.host}`,
      { target, action },
      target,
    );
  }

  /** Builds the finding unless the same (kind, user, source) already fired inside the dedupe window. */
  private emit(
    parsed: ParsedOsAuthLine,
    atMs: number,
    severity: DetectorFinding['severity'],
    kind: string,
    summary: string,
    extra: Record<string, unknown> = {},
    userOverride?: string,
  ): HostAuthObservation {
    const user = userOverride ?? parsed.user ?? 'unknown';
    const source = parsed.sourceIp ?? parsed.host;
    // The key carries what the finding is about (command or target), so a forged line can only silence a
    // finding with the same content, never a different command or target by the same user.
    const subject = [extra['command'], extra['target']]
      .filter((v) => typeof v === 'string')
      .join(',');
    const key = `${kind}|${user}|${source}|${subject}`;
    const last = this.lastEmitted.get(key);
    if (last !== undefined && atMs - last >= 0 && atMs - last < this.config.authDedupeWindowMs) {
      return NONE;
    }
    this.lastEmitted.set(key, atMs);
    if (this.lastEmitted.size > MAX_DEDUPE_ENTRIES) this.prune(atMs);
    return {
      finding: {
        severity,
        kind,
        source,
        summary,
        evidence: {
          user,
          sourceIp: parsed.sourceIp,
          host: parsed.host,
          program: parsed.programName,
          ...(parsed.authMethod === undefined ? {} : { authMethod: parsed.authMethod }),
          ...extra,
          atMs,
        },
      },
      learnedKey: null,
    };
  }

  private prune(atMs: number): void {
    for (const [key, at] of this.lastEmitted) {
      if (atMs - at >= this.config.authDedupeWindowMs) this.lastEmitted.delete(key);
    }
    this.evictOldest(this.lastEmitted);
  }

  /**
   * Past the cap, drops entries with no failure in the window first, then the youngest of those with the
   * FEWEST failures. An account at threshold-1 or above is never evicted: when only such accounts are left,
   * the cap is allowed to stand, so a flood of fake usernames can neither reset nor push out a real counter.
   */
  private evictSudoFailures(windowStart: number): void {
    if (this.sudoFailures.size <= MAX_DEDUPE_ENTRIES) return;
    for (const [name, times] of this.sudoFailures) {
      if (!times.some((t) => t >= windowStart)) this.sudoFailures.delete(name);
    }
    if (this.sudoFailures.size <= MAX_DEDUPE_ENTRIES) return;
    const protectedFrom = Math.max(1, this.config.authSudoFailureThreshold - 1);
    const evictable = [...this.sudoFailures.entries()]
      .filter(([, times]) => times.length < protectedFrom)
      .sort((a, b) => a[1].length - b[1].length || (b[1][0] ?? 0) - (a[1][0] ?? 0));
    for (const [name] of evictable) {
      if (this.sudoFailures.size <= MAX_DEDUPE_ENTRIES * 0.9) return;
      this.sudoFailures.delete(name);
    }
    // Hard memory ceiling: only protected accounts are left and there are far too many, so the oldest go.
    for (const name of this.sudoFailures.keys()) {
      if (this.sudoFailures.size <= MAX_DEDUPE_ENTRIES * HARD_CAP_FACTOR) return;
      this.sudoFailures.delete(name);
    }
  }

  /** Drops the oldest entries past the cap instead of clearing the map, so a flood of new keys cannot reset every counter. */
  private evictOldest<V>(map: Map<string, V>): void {
    for (const key of map.keys()) {
      if (map.size <= MAX_DEDUPE_ENTRIES) return;
      map.delete(key);
    }
  }
}
