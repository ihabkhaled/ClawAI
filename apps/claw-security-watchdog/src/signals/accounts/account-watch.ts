/**
 * Sign-ins per ACCOUNT. The log watcher counts per address, so a guesser who changes address for
 * every try is invisible to it.
 */
import { setBounded } from '../../watchers/bounded-map';
import type { DetectorFinding } from '../../watchers/log/types';
import { SIGNAL_KINDS } from '../signals.constants';
import type { AuthActivityEntry } from './auth-activity.types';

export const ACCOUNT_FAILURE_LIMIT = 10;
export const ACCOUNT_WINDOW_MS = 15 * 60_000;
const REPEAT_MS = 60 * 60_000;
const MAX_ACCOUNTS = 10_000;
/** Failures kept per account: enough to count, bounded under a flood. */
const MAX_FAILURES_KEPT = 100;

interface Failure {
  atMs: number;
  address: string;
}

interface AccountState {
  failures: Failure[];
  reportedMs: number | null;
}

export class AccountWatch {
  private readonly accounts = new Map<string, AccountState>();

  observe(entry: AuthActivityEntry): DetectorFinding | null {
    if (entry.type === 'session-refresh') return null;
    const atMs = Date.parse(entry.at);
    const state = this.accounts.get(entry.accountKey) ?? { failures: [], reportedMs: null };
    state.failures = state.failures
      .filter((failure) => atMs - failure.atMs <= ACCOUNT_WINDOW_MS)
      .slice(-MAX_FAILURES_KEPT);
    if (entry.type === 'sign-in-ok') return this.success(entry, state);
    state.failures.push({ atMs, address: entry.ipAddress ?? 'unknown' });
    setBounded(this.accounts, entry.accountKey, state, MAX_ACCOUNTS);
    if (state.failures.length < ACCOUNT_FAILURE_LIMIT) return null;
    if (state.reportedMs !== null && atMs - state.reportedMs < REPEAT_MS) return null;
    state.reportedMs = atMs;
    return this.finding('suspicious', SIGNAL_KINDS.ACCOUNT_FAILURES, entry, state.failures, {
      summary: `Many failed sign-ins for the account ${entry.account}`,
    });
  }

  private success(entry: AuthActivityEntry, state: AccountState): DetectorFinding | null {
    const { failures } = state;
    this.accounts.delete(entry.accountKey);
    if (failures.length < ACCOUNT_FAILURE_LIMIT) return null;
    return this.finding('confirmed-threat', SIGNAL_KINDS.ACCOUNT_BREACHED, entry, failures, {
      summary: `A sign-in to the account ${entry.account} worked after many failures`,
    });
  }

  private finding(
    severity: DetectorFinding['severity'],
    kind: string,
    entry: AuthActivityEntry,
    failures: readonly Failure[],
    { summary }: { summary: string },
  ): DetectorFinding {
    return {
      severity,
      kind,
      source: `account:${entry.account}`,
      summary,
      evidence: {
        account: entry.account,
        failures: failures.length,
        addresses: [...new Set(failures.map((failure) => failure.address))].slice(0, 20),
        windowMinutes: ACCOUNT_WINDOW_MS / 60_000,
        ...(entry.type === 'sign-in-ok' ? { signedInFrom: entry.ipAddress } : {}),
      },
    };
  }
}
