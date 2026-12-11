/** The answer of `GET /api/admin/watchdog/signals`. Every date is ISO text. */
import type { InsightsWindow } from '../explorer/explorer.types';

export interface SignalDecoyHit {
  at: string;
  address: string;
  method: string;
  path: string;
  userAgent: string;
}

export interface SignalSessionChange {
  at: string;
  account: string;
  changes: string[];
  fromAddress: string | null;
  toAddress: string | null;
  fromCountry: string | null;
  toCountry: string | null;
  fromProgram: string;
  toProgram: string;
  alerted: boolean;
}

export interface SignalAccount {
  account: string;
  failed: number;
  succeeded: number;
  addresses: number;
  lastFailedAt: string | null;
  lastSucceededAt: string | null;
}

export interface SignalSecretLeak {
  at: string;
  shape: string;
  place: string;
  where: string;
  verified: boolean;
}

export interface SignalBudgetCount {
  budget: string;
  layer: string;
  count: number;
}

export interface SignalLimitedAddress {
  address: string;
  budget: string;
  count: number;
}

export interface SignalBotCount {
  botClass: string;
  name: string;
  count: number;
}

export interface SignalBotAddress extends SignalBotCount {
  address: string;
}

export interface SignalOutbound {
  at: string;
  containerName: string;
  remoteAddress: string;
  remotePort: number;
  attackAddress: string | null;
  attackRequest: string | null;
}

export interface SignalsData {
  decoys: SignalDecoyHit[];
  sessions: SignalSessionChange[];
  accounts: SignalAccount[];
  /** Where the sessions and accounts come from; `lastSuccessAt: null` = never read. */
  signInFeed: { lastSuccessAt: string | null; error: string | null };
  secrets: SignalSecretLeak[];
  /** null until the first scan of the public pages; off where no edge address is configured. */
  responseScan: { lastRunAt: string; checked: number } | null;
  rateLimits: { budgets: SignalBudgetCount[]; addresses: SignalLimitedAddress[] };
  bots: { classes: SignalBotCount[]; names: SignalBotCount[]; addresses: SignalBotAddress[] };
  outbound: SignalOutbound[];
}

export interface SignalsOverview extends SignalsData {
  window: InsightsWindow;
}

export interface SignalsReaderPort {
  read(since: Date): Promise<SignalsData>;
}
