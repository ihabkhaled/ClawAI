import type { InsightsWindow } from '../explorer/explorer.types';
import type { AttackOutcome } from '../outcome/attack-outcome.constants';

export interface AttackFunnel {
  attackRequests: number;
  refusedAtEdge: number;
  reachedApp: number;
  served: number;
}

export interface TopAttacker {
  source: string;
  requests: number;
  outcomes: Record<string, number>;
  banned: boolean;
  lastSeenAt: string;
}

export interface FamilyTimeline {
  names: string[];
  timeline: { bucketStart: string; counts: Record<string, number> }[];
}

export interface AttentionItem {
  id: string;
  kind: string;
  source: string | null;
  outcome: string | null;
  explanation: string;
  lastSeenAt: string | null;
}

export interface SelfTestStatus {
  lastOkAt: string | null;
  lastFailedAt: string | null;
  logToAlertSeconds: number | null;
}

/** The body of `GET /api/admin/watchdog/dashboard`. */
export interface DashboardResult {
  window: InsightsWindow;
  funnel: AttackFunnel;
  topAttackers: TopAttacker[];
  families: FamilyTimeline;
  hourOfDay: number[];
  needsAttention: AttentionItem[];
  timeToAcknowledge: { medianMinutes: number | null; count: number };
  selfTest: SelfTestStatus;
}

export interface OutcomeRow {
  outcome: unknown;
  count: number;
}

export interface AttackerRow {
  source: string;
  requests: number;
  lastSeenAt: string;
  outcomes: OutcomeRow[];
}

export interface FamilyRow {
  index: number;
  family: unknown;
  count: number;
}

export interface HourRow {
  hour: number | null;
  count: number;
}

export interface AttentionRow {
  _id: unknown;
  kind?: string | null;
  source?: string | null;
  outcome?: AttackOutcome | null;
  outcomeCounts?: Partial<Record<AttackOutcome, number>> | null;
  explanation?: string | null;
  lastSeenAt?: Date | null;
  createdAt?: Date | null;
}

export interface AckRow {
  createdAt?: Date | null;
  acknowledgedAt?: Date | null;
}

/** What the reader pulls out of Mongo; `assembleDashboard` turns it into the API shape. */
export interface DashboardRaw {
  outcomes: OutcomeRow[];
  attackers: AttackerRow[];
  /** Sources among `attackers` whose latest fail2ban record is a ban. */
  bannedSources: string[];
  families: FamilyRow[];
  hours: HourRow[];
  attention: AttentionRow[];
  acknowledgements: AckRow[];
  selfTest: SelfTestStatus;
}

export interface DashboardReaderPort {
  read(window: InsightsWindow, now: Date): Promise<DashboardRaw>;
}
