import type { WatchdogInsightsWindow } from '@/enums/watchdog-insights-window.enum';

import type { TranslateFunction } from './i18n.types';
import type { WatchdogLoadError } from './security-watchdog.types';

export type WatchdogDashboardFunnelData = {
  attackRequests: number;
  refusedAtEdge: number;
  reachedApp: number;
  served: number;
};

export type WatchdogDashboardAttacker = {
  source: string;
  requests: number;
  outcomes: Record<string, number>;
  banned: boolean;
  lastSeenAt: string | null;
};

export type WatchdogDashboardBucket = { bucketStart: string; counts: Record<string, number> };

export type WatchdogDashboardAttentionItem = {
  id: string;
  kind: string;
  source: string | null;
  outcome: string | null;
  explanation: string;
  lastSeenAt: string | null;
};

export type WatchdogDashboardSelfTest = {
  lastOkAt: string | null;
  lastFailedAt: string | null;
  logToAlertSeconds: number | null;
};

export type WatchdogDashboardAckTime = { medianMinutes: number | null; count: number };

/** `GET /admin/watchdog/dashboard?window=` */
export type WatchdogDashboardData = {
  funnel: WatchdogDashboardFunnelData;
  topAttackers: WatchdogDashboardAttacker[];
  families: { names: string[]; timeline: WatchdogDashboardBucket[] };
  /** 24 counts, hour 0 to 23 UTC. */
  hourOfDay: number[];
  needsAttention: WatchdogDashboardAttentionItem[];
  timeToAcknowledge: WatchdogDashboardAckTime;
  selfTest: WatchdogDashboardSelfTest;
};

export type WatchdogDashboardFunnelStep = {
  key: keyof WatchdogDashboardFunnelData;
  count: number;
  percent: number;
};

export type WatchdogDashboardFamilyRow = {
  name: string;
  total: number;
  points: { bucketStart: string; count: number; percent: number }[];
};

export type WatchdogDashboardHourCell = { hour: string; count: number; level: number };

export type WatchdogDashboardView = {
  window: WatchdogInsightsWindow;
  setWindow: (window: WatchdogInsightsWindow) => void;
  data: WatchdogDashboardData | null;
  isLoading: boolean;
  error: WatchdogLoadError | null;
  retry: () => void;
};

export type WatchdogDashboardPanelProps = {
  dashboard: WatchdogDashboardView;
  t: TranslateFunction;
};

export type WatchdogDashboardAttentionProps = {
  items: readonly WatchdogDashboardAttentionItem[];
  t: TranslateFunction;
};

export type WatchdogDashboardFunnelProps = {
  funnel: WatchdogDashboardFunnelData;
  t: TranslateFunction;
};

export type WatchdogDashboardAttackersProps = {
  attackers: WatchdogDashboardAttacker[];
  t: TranslateFunction;
};

export type WatchdogDashboardAddressProps = { source: string; t: TranslateFunction };

export type WatchdogDashboardOutcomeMixProps = {
  outcomes: Record<string, number>;
  t: TranslateFunction;
};

export type WatchdogDashboardFamiliesProps = {
  families: WatchdogDashboardData['families'];
  t: TranslateFunction;
};

export type WatchdogDashboardHeatmapProps = {
  hours: readonly number[];
  t: TranslateFunction;
};

export type WatchdogDashboardHealthProps = {
  ackTime: WatchdogDashboardAckTime;
  selfTest: WatchdogDashboardSelfTest;
  t: TranslateFunction;
};

export type WatchdogDashboardGlossaryProps = { t: TranslateFunction };
