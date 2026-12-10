import { toHttpEvidence } from '../../../../outcome/http-evidence';
import { setBounded } from '../../../bounded-map';
import { pathnameOf } from '../../../request-path';
import type { LogWatcherConfig } from '../../config';
import type { DetectorFinding, ParsedNginxAccessLine } from '../../types';
import type { AttackRecord } from './attack-history';
import { API_PREFIX, MAX_TRACKED_SOURCES } from './behaviour.constants';

type LargeResponseConfig = Pick<LogWatcherConfig, 'largeResponseBytes' | 'attackMemoryMs'>;

/** A big answer from the API to an address that attacked minutes earlier: data may be leaving. */
export class LargeResponseAfterAttackDetector {
  private readonly reported = new Map<string, number>();

  constructor(private readonly config: LargeResponseConfig) {}

  observe(
    line: ParsedNginxAccessLine,
    atMs: number,
    attack: AttackRecord | null,
  ): DetectorFinding | null {
    if (!attack || line.status < 200 || line.status > 299) return null;
    if (line.bytesSent < this.config.largeResponseBytes) return null;
    if (!pathnameOf(line.path).startsWith(API_PREFIX)) return null;
    const last = this.reported.get(line.remoteAddr);
    if (last !== undefined && atMs - last < this.config.attackMemoryMs) return null;
    setBounded(this.reported, line.remoteAddr, atMs, MAX_TRACKED_SOURCES);
    const evidence = toHttpEvidence(line);
    return {
      severity: 'suspicious',
      kind: 'large-response-after-attack',
      outcome: evidence.outcome,
      source: line.remoteAddr,
      summary: `A large API response (${line.bytesSent} bytes) went to "${line.remoteAddr}" after it attacked: "${evidence.method} ${evidence.path}"`,
      evidence: {
        ...evidence,
        attackSign: attack.lastSign,
        attackAt: new Date(attack.lastAtMs).toISOString(),
      },
    };
  }
}
