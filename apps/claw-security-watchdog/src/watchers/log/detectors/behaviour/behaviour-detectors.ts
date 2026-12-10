import { isScannerProbe } from '../../../../outcome/classify-outcome';
import type { LogWatcherConfig } from '../../config';
import type { DetectorFinding, ParsedNginxAccessLine } from '../../types';
import { AttackHistory } from './attack-history';
import { LargeResponseAfterAttackDetector } from './large-response-after-attack.detector';
import { MethodAnomalyDetector } from './method-anomaly.detector';
import { PathSweepDetector } from './path-sweep.detector';
import { SlowScanDetector } from './slow-scan.detector';
import { SuccessAfterAttackDetector } from './success-after-attack.detector';

/** What the other detectors already said about this line. */
export interface LineSignals {
  /** Attack text worth remembering the address for (`marksSource`), not just any match. */
  hasAttackSignature: boolean;
  /** `credential-attack-succeeded` fired: that success is not reported twice. */
  credentialReported: boolean;
}

/**
 * Detectors that judge what an address DOES over many requests, not what one request says. A crawler
 * whose address was verified is left out: following dead links is its job.
 */
export class BehaviourDetectors {
  private readonly sweep: PathSweepDetector;
  private readonly slowScan: SlowScanDetector;
  private readonly method = new MethodAnomalyDetector();
  private readonly history: AttackHistory;
  private readonly success: SuccessAfterAttackDetector;
  private readonly large: LargeResponseAfterAttackDetector;

  constructor(config: LogWatcherConfig) {
    this.sweep = new PathSweepDetector(config);
    this.slowScan = new SlowScanDetector(config);
    this.history = new AttackHistory(config.attackMemoryMs);
    this.success = new SuccessAfterAttackDetector(config);
    this.large = new LargeResponseAfterAttackDetector(config);
  }

  observe(line: ParsedNginxAccessLine, atMs: number, signals: LineSignals): DetectorFinding[] {
    if (line.crawlerVerdict === 'verified') return [];
    const source = line.remoteAddr;
    // Judged before this line is remembered: the question is whether the address attacked EARLIER.
    const attack = this.history.recent(source, atMs);
    const success = signals.credentialReported ? null : this.success.observe(line, atMs, attack);
    // One success is one event: the large-response check speaks only when the other did not.
    const large = success ? null : this.large.observe(line, atMs, attack);
    const method = this.method.observe(line, atMs);
    const sweep = this.sweep.observe(line, atMs);
    const slowScan = this.slowScan.observe(line, atMs);

    if (isScannerProbe(line.path)) this.history.mark(source, 'scanner-probe', atMs);
    if (method) this.history.mark(source, 'method-anomaly', atMs);
    if (sweep) this.history.mark(source, 'path-sweep', atMs);
    if (slowScan) this.history.mark(source, 'slow-scan', atMs);
    if (signals.hasAttackSignature) this.history.mark(source, 'attack-signature', atMs);

    return [success, large, method, sweep, slowScan].filter((finding) => finding !== null);
  }
}
