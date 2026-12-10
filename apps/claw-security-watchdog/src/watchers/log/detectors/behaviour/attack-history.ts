import { setBounded } from '../../../bounded-map';
import { MAX_TRACKED_SOURCES } from './behaviour.constants';

export type AttackSign =
  'attack-signature' | 'scanner-probe' | 'path-sweep' | 'slow-scan' | 'method-anomaly';

export interface AttackRecord {
  lastAtMs: number;
  lastSign: AttackSign;
  /** Last attack text in a request, which `credential-attack-succeeded` already watches for sign-ins. */
  signatureAtMs: number | null;
}

/** Which addresses attacked recently. */
export class AttackHistory {
  private readonly bySource = new Map<string, AttackRecord>();

  constructor(private readonly memoryMs: number) {}

  get trackedSources(): number {
    return this.bySource.size;
  }

  mark(source: string, sign: AttackSign, atMs: number): void {
    const known = this.bySource.get(source);
    setBounded(
      this.bySource,
      source,
      {
        lastAtMs: atMs,
        lastSign: sign,
        signatureAtMs: sign === 'attack-signature' ? atMs : (known?.signatureAtMs ?? null),
      },
      MAX_TRACKED_SOURCES,
    );
  }

  recent(source: string, atMs: number): AttackRecord | null {
    const known = this.bySource.get(source);
    return known && atMs - known.lastAtMs < this.memoryMs ? known : null;
  }
}
