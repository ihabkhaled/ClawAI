/**
 * Everything the signals need from the log watcher, in one place: it hands over each line it reads
 * and publishes the findings that come back.
 */
import { isIP } from 'node:net';
import { storedPath } from '../outcome/http-evidence';
import type { DetectorFinding, ParsedNginxAccessLine, RawLogLine } from '../watchers/log/types';
import { isPrivateNetworkAddress } from '../watchers/network/net-utils';
import { DecoyDetector } from './decoy/decoy.detector';
import { sharedRecentAttacks, type RecentAttacks } from './outbound/recent-attacks';
import { SecretLeakDetector } from './secrets/secret-leak.detector';
import { classifyClient } from './traffic/bot-class';
import { classifyRateLimit } from './traffic/rate-limit-budget';
import { TrafficPressureDetector } from './traffic/traffic-pressure.detector';
import { sharedTrafficRollup, type TrafficRollup } from './traffic/traffic-rollup';

export interface SignalsTapDeps {
  secrets?: SecretLeakDetector;
  rollup?: TrafficRollup;
  attacks?: RecentAttacks;
}

export class SignalsTap {
  private readonly decoys = new DecoyDetector();
  private readonly pressure = new TrafficPressureDetector();
  private readonly secrets: SecretLeakDetector;
  private readonly rollup: TrafficRollup;
  private readonly attacks: RecentAttacks;

  constructor(deps: SignalsTapDeps = {}) {
    this.secrets = deps.secrets ?? new SecretLeakDetector();
    this.rollup = deps.rollup ?? sharedTrafficRollup;
    this.attacks = deps.attacks ?? sharedRecentAttacks;
  }

  /** Every raw line of every log. */
  observeLine(raw: RawLogLine, atMs: number = Date.now()): DetectorFinding[] {
    const first = raw.source === 'nginx-access' ? raw.line.slice(0, raw.line.indexOf(' ')) : '';
    return this.secrets.observe(
      raw.line,
      { type: raw.source, where: raw.filePath, ...(isIP(first) ? { address: first } : {}) },
      atMs,
    );
  }

  /** Every parsed request. `isAttack` = it carried attack text. */
  observeAccess(line: ParsedNginxAccessLine, atMs: number, isAttack: boolean): DetectorFinding[] {
    const decoy = this.decoys.observe(line, atMs);
    // Only an attack a service actually received can make that service call out.
    if (isAttack && line.edge !== undefined && line.edge.upstreamAddr !== '') {
      this.attacks.note({
        atMs,
        address: line.remoteAddr,
        method: line.method.slice(0, 16),
        path: storedPath(line.path),
      });
    }
    return [decoy, ...this.countTraffic(line, atMs)].filter((finding) => finding !== null);
  }

  /** Our own containers (health checks, jobs) are not visitors, so they are not counted. */
  private countTraffic(line: ParsedNginxAccessLine, atMs: number): (DetectorFinding | null)[] {
    const address = line.remoteAddr;
    if (isPrivateNetworkAddress(address)) return [];
    const { botClass, name } = classifyClient(line);
    const kept = botClass === 'browser' ? '' : address;
    this.rollup.add({ type: 'bot', group: botClass, name, address: kept }, atMs);
    const findings: (DetectorFinding | null)[] = [];
    if (botClass === 'fake-crawler') {
      findings.push(this.pressure.observeFakeCrawler(address, name, atMs));
    }
    const limited = classifyRateLimit(line);
    if (limited !== null) {
      this.rollup.add(
        { type: 'rate-limit', group: limited.budget, name: limited.layer, address },
        atMs,
      );
      findings.push(this.pressure.observeRateLimit(address, limited.budget, atMs));
    }
    return findings;
  }
}
