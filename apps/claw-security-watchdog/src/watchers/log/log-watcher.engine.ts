import { randomUUID } from 'node:crypto';
import { emitWatchdogEvent, type WatchdogEvent } from '../../shared/event-bus';
import { loadLogWatcherConfig, type LogWatcherConfig } from './config';
import { parseAppLogLine } from './parsers/app-log.parser';
import { parseNginxAccessLine } from './parsers/nginx-access-log.parser';
import { parseNginxErrorLine } from './parsers/nginx-error-log.parser';
import { parseOsAuthLine } from './parsers/auth-log.parser';
import { detectAttackSignatures } from './detectors/attack-signature.detector';
import { AdminRouteAccessGate } from './detectors/admin-route-access.detector';
import { CredentialAttackDetector } from './detectors/credential-attack.detector';
import { detectProbeSucceeded } from './detectors/probe-succeeded.detector';
import { AuthFailureBurstDetector } from './detectors/auth-failure-burst.detector';
import { ErrorRateSpikeDetector } from './detectors/error-rate-spike.detector';
import { LogTamperDetector } from './detectors/log-tamper.detector';
import { HostAuthDetector } from './detectors/host-auth.detector';
import {
  InMemoryAuthSourceBaselineStore,
  type AuthSourceBaselineStore,
} from './auth-source-baseline';
import { logger } from '../../shared/logger';
import type { DetectorFinding, LogLineSource, ParsedLogLine, RawLogLine } from './types';

export type EmitFn = (event: WatchdogEvent) => void;

/**
 * Pure line-processing engine for the log watcher: parses a raw line
 * according to its source, runs it through the relevant detectors, and
 * publishes a `WatchdogEvent` per real finding. Has no file-system
 * dependency of its own (see `tail-file.ts`/`index.ts` for that), so it can
 * be unit-tested by feeding it synthetic `RawLogLine`s directly.
 */
export class LogWatcherEngine {
  private readonly authBurst: AuthFailureBurstDetector;
  private readonly errorSpike: ErrorRateSpikeDetector;
  private readonly tamper: LogTamperDetector;
  private readonly hostAuth: HostAuthDetector;
  private readonly adminGate: AdminRouteAccessGate;
  private readonly credentialAttack = new CredentialAttackDetector();

  constructor(
    config: LogWatcherConfig = loadLogWatcherConfig(),
    private readonly emit: EmitFn = emitWatchdogEvent,
    private readonly authBaseline: AuthSourceBaselineStore = new InMemoryAuthSourceBaselineStore(),
  ) {
    this.authBurst = new AuthFailureBurstDetector(config);
    this.errorSpike = new ErrorRateSpikeDetector(config);
    this.tamper = new LogTamperDetector(config);
    this.hostAuth = new HostAuthDetector(config);
    this.adminGate = new AdminRouteAccessGate(config);
    this.hostAuth.seed(null, Date.now());
  }

  /** Loads the persisted ssh-source baseline once, before any line is read; a failed load alerts on every new source. */
  async initAuthBaseline(): Promise<void> {
    let stored: Set<string> | null = null;
    try {
      stored = await this.authBaseline.load();
    } catch (error) {
      // A failed load is NOT a first run: seed an empty baseline (every new source alerts) and never open
      // the silent learning window, which would let an attacker's first logins be learned unannounced.
      logger.warn(
        { error: error instanceof Error ? error.message : String(error) },
        'auth ssh baseline could not be loaded; every new ssh source will alert until it can be',
      );
      this.hostAuth.seed(new Set(), Date.now());
      return;
    }
    this.hostAuth.seed(stored, Date.now());
    if (stored === null) await this.persistAuthSources([]);
  }

  private async persistAuthSources(keys: readonly string[]): Promise<void> {
    try {
      await this.authBaseline.add(keys);
    } catch (error) {
      logger.warn(
        { error: error instanceof Error ? error.message : String(error) },
        'auth ssh baseline could not be saved; kept in memory',
      );
    }
  }

  /** Call once per line read off disk, in file order. */
  processLine(raw: RawLogLine): void {
    const parsed = this.parse(raw.source, raw.line);
    if (!parsed) return;

    const timeMs = parsed.time ? parsed.time.getTime() : null;
    const tamperFinding = this.tamper.observeLine(raw.filePath, raw.seq, timeMs);
    if (tamperFinding) this.publish(tamperFinding, raw.filePath);

    switch (parsed.kind) {
      case 'nginx-access':
        this.processAccessLine(parsed, raw.filePath);
        break;
      case 'os-auth':
        this.processAuthLine(parsed, raw.filePath);
        break;
      case 'app':
        if (parsed.level === 'error' || parsed.level === 'fatal') {
          const atMs = parsed.time?.getTime() ?? Date.now();
          const finding = this.errorSpike.observeError(raw.filePath, atMs);
          if (finding) this.publish(finding, raw.filePath);
        }
        break;
      case 'nginx-error':
        if (
          parsed.level === 'crit' ||
          parsed.level === 'error' ||
          parsed.level === 'emerg' ||
          parsed.level === 'alert'
        ) {
          const atMs = parsed.time?.getTime() ?? Date.now();
          const finding = this.errorSpike.observeError(raw.filePath, atMs);
          if (finding) this.publish(finding, raw.filePath);
        }
        break;
      default:
        break;
    }
  }

  /** Call whenever a watched file is found to have shrunk since the previous read. */
  notifyTruncation(filePath: string, _previousSize: number, newSize: number): void {
    const finding = this.tamper.observeFileSize(filePath, newSize);
    if (finding) this.publish(finding, filePath);
  }

  private parse(source: LogLineSource, line: string): ParsedLogLine | null {
    switch (source) {
      case 'nginx-access':
        return parseNginxAccessLine(line);
      case 'nginx-error':
        return parseNginxErrorLine(line);
      case 'os-auth':
        return parseOsAuthLine(line);
      case 'app':
        return parseAppLogLine(line);
      default:
        return null;
    }
  }

  private processAccessLine(
    parsed: Extract<ParsedLogLine, { kind: 'nginx-access' }>,
    filePath: string,
  ): void {
    const findings: DetectorFinding[] = [];

    const attack = detectAttackSignatures(parsed);
    if (attack) findings.push(attack);

    const atMs = parsed.time?.getTime() ?? Date.now();
    const admin = this.adminGate.observe(parsed, atMs, attack !== null);
    if (admin) findings.push(admin);

    // Published on their own, never merged into a combined kind: the kind is what classifies them.
    const probe = detectProbeSucceeded(parsed);
    if (probe) this.publish(probe, filePath);
    const credential = this.credentialAttack.observe(parsed, atMs, attack !== null);
    if (credential) this.publish(credential, filePath);

    if (findings.length === 0) return;

    if (findings.length > 1) {
      this.publish(
        {
          severity: 'confirmed-threat',
          kind: findings.map((f) => f.kind).join('+'),
          source: parsed.remoteAddr,
          summary: `Multiple independent signals on one request ("${parsed.method} ${parsed.path}"): ${findings
            .map((f) => f.kind)
            .join(', ')}`,
          evidence: { line: parsed.raw, findings },
        },
        filePath,
      );
      return;
    }

    const [onlyFinding] = findings;
    if (!onlyFinding) return;
    this.publish(onlyFinding, filePath);
  }

  private processAuthLine(
    parsed: Extract<ParsedLogLine, { kind: 'os-auth' }>,
    filePath: string,
  ): void {
    if (!parsed.time) return;
    const atMs = parsed.time.getTime();
    const sourceKey = parsed.sourceIp ?? parsed.user ?? parsed.host;

    if (parsed.event === 'auth-failure') {
      const finding = this.authBurst.observeAuthFailure(sourceKey, atMs);
      if (finding) this.publish(finding, filePath);
    } else if (parsed.event === 'auth-success') {
      const finding = this.authBurst.observeAuthSuccess(sourceKey, atMs);
      if (finding) this.publish(finding, filePath);
    }

    const observation = this.hostAuth.observe(parsed, atMs);
    if (observation.finding) this.publish(observation.finding, filePath);
    if (observation.learnedKey !== null) void this.persistAuthSources([observation.learnedKey]);
  }

  private publish(finding: DetectorFinding, filePath: string): void {
    const event: WatchdogEvent = {
      id: randomUUID(),
      domain: 'log',
      severity: finding.severity,
      source: finding.source,
      detectedAt: new Date().toISOString(),
      summary: finding.summary,
      rawEvidence: { filePath, kind: finding.kind, evidence: finding.evidence },
    };
    this.emit(event);
  }
}
