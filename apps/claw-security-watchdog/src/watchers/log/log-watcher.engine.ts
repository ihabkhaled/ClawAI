import { randomUUID } from 'node:crypto';
import { emitWatchdogEvent, type WatchdogEvent } from '../../shared/event-bus';
import { loadLogWatcherConfig, type LogWatcherConfig } from './config';
import { parseAppLogLine } from './parsers/app-log.parser';
import { parseNginxAccessLine } from './parsers/nginx-access-log.parser';
import { UnparsedLineMonitor } from './parsers/unparsed-line.monitor';
import { parseNginxErrorLine } from './parsers/nginx-error-log.parser';
import { parseOsAuthLine } from './parsers/auth-log.parser';
import { detectAttackSignatures, marksSource } from './detectors/attack-signature.detector';
import { LoginFloodDetector } from './detectors/login-flood.detector';
import { ResponseSizeBaseline } from './detectors/response-size-baseline';
import { researchScannerOf } from '../../ip-intel/research-scanners';
import { AdminRouteAccessGate } from './detectors/admin-route-access.detector';
import { CredentialAttackDetector } from './detectors/credential-attack.detector';
import { detectProbeSucceeded } from './detectors/probe-succeeded.detector';
import { SourceSuccessMemory } from './detectors/source-success.memory';
import { BehaviourDetectors } from './detectors/behaviour/behaviour-detectors';
import { isExposureProbeRequest } from '../../operations/exposure/is-exposure-probe';
import { isSelfProbeRequest } from '../../self-test/is-self-probe';
import { NO_CONTENT_OUTCOMES } from '../../outcome/attack-outcome.constants';
import { storedPath, toHttpEvidence } from '../../outcome/http-evidence';
import { AuthFailureBurstDetector } from './detectors/auth-failure-burst.detector';
import { ErrorRateSpikeDetector } from './detectors/error-rate-spike.detector';
import { LogTamperDetector } from './detectors/log-tamper.detector';
import { HostAuthDetector } from './detectors/host-auth.detector';
import {
  InMemoryAuthSourceBaselineStore,
  type AuthSourceBaselineStore,
} from './auth-source-baseline';
import { logger } from '../../shared/logger';
import { SignalsTap } from '../../signals/signals-tap';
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
  private readonly credentialAttack: CredentialAttackDetector;
  private readonly loginFlood: LoginFloodDetector;
  private readonly responseSizes = new ResponseSizeBaseline();
  private readonly unparsed = new UnparsedLineMonitor();
  private readonly successes: SourceSuccessMemory;
  private readonly behaviour: BehaviourDetectors;
  private readonly accessPaths: ReadonlySet<string>;
  /** Decoys, leaked secrets and traffic counts (ADR-283). */
  private readonly signals = new SignalsTap();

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
    this.credentialAttack = new CredentialAttackDetector(config.loginPaths);
    this.loginFlood = new LoginFloodDetector(config.loginPaths);
    this.successes = new SourceSuccessMemory(config);
    this.behaviour = new BehaviourDetectors(config);
    this.accessPaths = new Set(config.nginxAccessLogPaths);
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
    for (const leak of this.signals.observeLine(raw)) this.publish(leak, raw.filePath);
    const parsed = this.parse(raw.source, raw.line);
    if (!parsed) {
      if (raw.source === 'nginx-access') {
        const gap = this.unparsed.observe(raw.filePath, raw.line, Date.now());
        if (gap) this.publish(gap, raw.filePath);
      }
      return;
    }

    // Our own test request: recorded, and never fed to any detector or counter.
    if (parsed.kind === 'nginx-access' && isSelfProbeRequest(parsed)) {
      this.publishSelfProbe(parsed, raw.filePath);
      return;
    }

    // Our own outside-in exposure check asks for files an attacker asks for (ADR-284).
    if (parsed.kind === 'nginx-access' && isExposureProbeRequest(parsed)) return;

    this.checkTimeline(raw, parsed.time?.getTime() ?? null);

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

  /**
   * Production tails one file as both access and error log, and the two readers do not move together:
   * only the access reader keeps that file's timeline, or the other one looks like time going back.
   */
  private checkTimeline(raw: RawLogLine, timeMs: number | null): void {
    if (raw.source === 'nginx-error' && this.accessPaths.has(raw.filePath)) return;
    const finding = this.tamper.observeLine(raw.filePath, raw.seq, timeMs);
    if (finding) this.publish(finding, raw.filePath);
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
    const atMs = parsed.time?.getTime() ?? Date.now();
    // Read before this line is remembered: the question is whether the address had been let in EARLIER.
    const priorSuccess = this.successes.of(parsed.remoteAddr);
    this.successes.observe(parsed, atMs);
    const researchScanner = researchScannerOf(parsed.remoteAddr);
    // Every web finding says who this address is: whether it was ever let in, and a known scanner's name.
    const withContext = (finding: DetectorFinding): DetectorFinding => ({
      ...finding,
      evidence: {
        ...(finding.evidence as Record<string, unknown>),
        priorSuccess,
        ...(researchScanner === null ? {} : { researchScanner }),
      },
    });
    const publishWeb = (finding: DetectorFinding | null): void => {
      if (finding) this.publish(withContext(finding), filePath);
    };

    const attack = detectAttackSignatures(parsed);
    if (!attack) this.responseSizes.learn(parsed);
    const findings: DetectorFinding[] = [];
    if (attack) findings.push(withContext(this.withResponseSize(attack, parsed)));

    const admin = this.adminGate.observe(parsed, atMs, attack !== null);
    if (admin) findings.push(withContext(admin));

    // Published on their own, never merged into a combined kind: the kind is what classifies them.
    publishWeb(detectProbeSucceeded(parsed));
    const marked = attack !== null && marksSource(attack);
    const credential = this.credentialAttack.observe(parsed, atMs, marked);
    publishWeb(credential);
    publishWeb(this.loginFlood.observe(parsed, atMs));
    const behaviour = this.behaviour.observe(parsed, atMs, {
      hasAttackSignature: marked,
      credentialReported: credential !== null,
    });
    for (const finding of behaviour) publishWeb(finding);
    for (const finding of this.signals.observeAccess(parsed, atMs, attack !== null)) {
      publishWeb(finding);
    }

    if (findings.length === 0) return;

    if (findings.length > 1) {
      const { outcome } = toHttpEvidence(parsed);
      this.publish(
        {
          // Two signals on a request that got nothing back are still only an attempt.
          severity: NO_CONTENT_OUTCOMES.includes(outcome) ? 'suspicious' : 'confirmed-threat',
          kind: findings.map((f) => f.kind).join('+'),
          source: parsed.remoteAddr,
          outcome,
          summary: `Multiple independent signals on one request ("${parsed.method} ${storedPath(parsed.path)}"): ${findings
            .map((f) => f.kind)
            .join(', ')}`,
          // The attack's matches, probe family and context stay at the top, where an alert reads them.
          evidence: {
            ...(findings[0]?.evidence as Record<string, unknown> | undefined),
            ...toHttpEvidence(parsed),
            findings,
          },
        },
        filePath,
      );
      return;
    }

    const [onlyFinding] = findings;
    if (!onlyFinding) return;
    this.publish(onlyFinding, filePath);
  }

  /** A served SQL or script injection also says how big the answer was next to the usual one. */
  private withResponseSize(
    attack: DetectorFinding,
    parsed: Extract<ParsedLogLine, { kind: 'nginx-access' }>,
  ): DetectorFinding {
    const evidence = attack.evidence as Record<string, unknown> & { categories: string[] };
    const injected = evidence.categories.some((name) => name === 'sqli' || name === 'xss');
    if (attack.outcome !== 'served' || !injected) return attack;
    const responseSize = this.responseSizes.compare(parsed);
    return {
      ...attack,
      summary: responseSize.larger ? `${attack.summary}. ${responseSize.note}` : attack.summary,
      evidence: { ...evidence, responseSize },
    };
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

  private publishSelfProbe(
    parsed: Extract<ParsedLogLine, { kind: 'nginx-access' }>,
    filePath: string,
  ): void {
    const evidence = toHttpEvidence(parsed);
    this.publish(
      {
        severity: 'info',
        kind: 'self-probe',
        outcome: evidence.outcome,
        source: parsed.remoteAddr,
        summary: `The watchdog's own test request was seen: "${evidence.method} ${evidence.path}" -> ${evidence.status ?? 'status unreadable'}`,
        evidence,
      },
      filePath,
    );
  }

  private publish(
    finding: Omit<DetectorFinding, 'severity'> & { severity: WatchdogEvent['severity'] },
    filePath: string,
  ): void {
    const event: WatchdogEvent = {
      id: randomUUID(),
      domain: 'log',
      severity: finding.severity,
      source: finding.source,
      detectedAt: new Date().toISOString(),
      summary: finding.summary,
      rawEvidence: {
        filePath,
        kind: finding.kind,
        ...(finding.outcome === undefined ? {} : { outcome: finding.outcome }),
        evidence: finding.evidence,
      },
    };
    this.emit(event);
  }
}
