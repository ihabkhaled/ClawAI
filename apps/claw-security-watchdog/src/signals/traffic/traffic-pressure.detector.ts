import { setBounded } from '../../watchers/bounded-map';
import type { DetectorFinding } from '../../watchers/log/types';
import { SIGNAL_KINDS } from '../signals.constants';

export const RATE_LIMIT_PRESSURE_COUNT = 300;
export const RATE_LIMIT_PRESSURE_WINDOW_MS = 10 * 60_000;
export const FAKE_CRAWLER_COUNT = 20;
export const FAKE_CRAWLER_WINDOW_MS = 60 * 60_000;
const MAX_ADDRESSES = 10_000;
const SIGN_IN_BUDGET = 'auth_login';

interface Window {
  startedMs: number;
  count: number;
}

/** Counts per address in fixed windows and answers true once, when the count first reaches the limit. */
class AddressCounter {
  private readonly windows = new Map<string, Window>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  hit(address: string, atMs: number): boolean {
    const current = this.windows.get(address);
    const window =
      current && atMs - current.startedMs < this.windowMs ? current : { startedMs: atMs, count: 0 };
    window.count += 1;
    setBounded(this.windows, address, window, MAX_ADDRESSES);
    return window.count === this.limit;
  }
}

/** Two quiet signals: an address that keeps hitting rate limits, and one that keeps posing as a crawler. */
export class TrafficPressureDetector {
  private readonly limited = new AddressCounter(
    RATE_LIMIT_PRESSURE_COUNT,
    RATE_LIMIT_PRESSURE_WINDOW_MS,
  );
  private readonly fakes = new AddressCounter(FAKE_CRAWLER_COUNT, FAKE_CRAWLER_WINDOW_MS);

  /** Summaries carry no count: the summary is part of an alert's identity. */
  observeRateLimit(address: string, budget: string, atMs: number): DetectorFinding | null {
    // A flood on sign-in already has its own alert (`login-failure-flood`).
    if (budget === SIGN_IN_BUDGET) return null;
    if (!this.limited.hit(address, atMs)) return null;
    return {
      severity: 'suspicious',
      kind: SIGNAL_KINDS.RATE_LIMIT_PRESSURE,
      source: address,
      summary: `${address} keeps hitting rate limits`,
      evidence: {
        address,
        budget,
        count: RATE_LIMIT_PRESSURE_COUNT,
        windowMinutes: RATE_LIMIT_PRESSURE_WINDOW_MS / 60_000,
      },
    };
  }

  observeFakeCrawler(address: string, claimed: string, atMs: number): DetectorFinding | null {
    if (!this.fakes.hit(address, atMs)) return null;
    return {
      severity: 'suspicious',
      kind: SIGNAL_KINDS.FAKE_CRAWLER_FLOOD,
      source: address,
      summary: `${address} keeps posing as a search crawler`,
      evidence: {
        address,
        claimed,
        count: FAKE_CRAWLER_COUNT,
        windowMinutes: FAKE_CRAWLER_WINDOW_MS / 60_000,
      },
    };
  }
}
