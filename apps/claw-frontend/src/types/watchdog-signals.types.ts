import type { WatchdogInsightsWindow } from '@/enums/watchdog-insights-window.enum';

import type { TranslateFunction } from './i18n.types';
import type { WatchdogLoadError } from './security-watchdog.types';

export type WatchdogSignalDecoy = {
  at: string;
  address: string;
  method: string;
  path: string;
  userAgent: string;
};

export type WatchdogSignalSession = {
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
};

export type WatchdogSignalAccount = {
  account: string;
  failed: number;
  succeeded: number;
  addresses: number;
  lastFailedAt: string | null;
  lastSucceededAt: string | null;
};

export type WatchdogSignalSecret = {
  at: string;
  shape: string;
  place: string;
  where: string;
  verified: boolean;
};

export type WatchdogSignalBudget = { budget: string; layer: string; count: number };
export type WatchdogSignalLimited = { address: string; budget: string; count: number };
export type WatchdogSignalBot = { botClass: string; name: string; count: number };
export type WatchdogSignalBotAddress = WatchdogSignalBot & { address: string };

export type WatchdogSignalOutbound = {
  at: string;
  containerName: string;
  remoteAddress: string;
  remotePort: number;
  attackAddress: string | null;
  attackRequest: string | null;
};

/** `GET /admin/watchdog/signals?window=` */
export type WatchdogSignalsData = {
  decoys: WatchdogSignalDecoy[];
  sessions: WatchdogSignalSession[];
  accounts: WatchdogSignalAccount[];
  signInFeed: { lastSuccessAt: string | null; error: string | null };
  secrets: WatchdogSignalSecret[];
  responseScan: { lastRunAt: string; checked: number } | null;
  rateLimits: { budgets: WatchdogSignalBudget[]; addresses: WatchdogSignalLimited[] };
  bots: {
    classes: WatchdogSignalBot[];
    names: WatchdogSignalBot[];
    addresses: WatchdogSignalBotAddress[];
  };
  outbound: WatchdogSignalOutbound[];
};

/** `address` set = the cell links to that address's profile. */
export type WatchdogSignalCell = { text: string; address?: string };

export type WatchdogSignalRow = { key: string; cells: WatchdogSignalCell[] };

export type WatchdogSignalSection = {
  /** Key under `adminWatchdog.signals.sections`. */
  id: string;
  /** Keys under `adminWatchdog.signals.columns`. */
  columns: string[];
  rows: WatchdogSignalRow[];
  /** Said above the table when the data behind it may be incomplete or has a state of its own. */
  note?: string;
};

export type WatchdogSignalsView = {
  window: WatchdogInsightsWindow;
  setWindow: (window: WatchdogInsightsWindow) => void;
  data: WatchdogSignalsData | null;
  isLoading: boolean;
  error: WatchdogLoadError | null;
  retry: () => void;
};

export type WatchdogSignalsPanelProps = { signals: WatchdogSignalsView; t: TranslateFunction };

export type WatchdogSignalsTableProps = { section: WatchdogSignalSection; t: TranslateFunction };
