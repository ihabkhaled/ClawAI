/**
 * `GET /admin/watchdog/{on-call,ops-status,posture}` (apps/claw-security-watchdog, ADR-284).
 * State, rule and verdict words stay as the service writes them; `constants/watchdog-operations.constants.ts`
 * maps each to its label.
 */
import type { TranslateFunction } from './i18n.types';
import type { WatchdogAlert } from './security-watchdog.types';
import type { WatchdogQueryState } from './watchdog-triage.types';

export type WatchdogWatcherProblem = {
  /** A watcher domain (`db-postgres`) or a scheduled job (`exploit-watch`). */
  name: string;
  state: string;
  reason: string | null;
  message: string;
  lastReportAt: string | null;
};

export type WatchdogWatcherSummary = {
  allReporting: boolean;
  total: number;
  reporting: number;
  problems: WatchdogWatcherProblem[];
};

export type WatchdogOnCall = {
  watchers: WatchdogWatcherSummary;
  alerts: WatchdogAlert[];
  total: number;
  lastDeployment: { at: string; sha: string } | null;
};

export type WatchdogPostureDeduction = {
  rule: string;
  points: number;
  count: number;
  examples: string[];
};

export type WatchdogPosture = {
  month: string;
  isCurrent: boolean;
  record: { computedAt: string; score: number; deductions: WatchdogPostureDeduction[] } | null;
  history: { month: string; score: number }[];
};

export type WatchdogExposureReport = {
  checkedAt: string;
  openPorts: number[];
  tls: { expiresAt: string | null } | null;
  issues: { id: string; severity: string; summary: string }[];
  inconclusive: string[];
};

export type WatchdogExposure = {
  /** null when no public host name is configured. */
  hostname: string | null;
  report: WatchdogExposureReport | null;
};

export type WatchdogProbedCve = {
  cve: string;
  probeName: string;
  requests: number;
  served: number;
  verdict: string;
  product: string | null;
  running: string | null;
};

export type WatchdogExploitWatch = {
  checkedAt: string;
  rows: WatchdogProbedCve[];
  inventory: { packages: boolean; images: boolean };
};

export type WatchdogDeploymentImpact = {
  at: string;
  sha: string;
  services: string[];
  alertsHourBefore: number;
  alertsHourAfter: number;
};

export type WatchdogOpsStatus = {
  watchers: WatchdogWatcherSummary;
  exposure: WatchdogExposure;
  exploitWatch: WatchdogExploitWatch | null;
  deployments: WatchdogDeploymentImpact[];
};

export type WatchdogOnCallPageController = {
  t: TranslateFunction;
  query: WatchdogQueryState;
  data: WatchdogOnCall | null;
  acknowledgingId: string | null;
  onAcknowledge: (id: string) => void;
};

export type WatchdogPosturePageController = {
  t: TranslateFunction;
  postureQuery: WatchdogQueryState;
  posture: WatchdogPosture | null;
  onSelectMonth: (month: string) => void;
  statusQuery: WatchdogQueryState;
  status: WatchdogOpsStatus | null;
};

export type WatchdogWatcherStatusProps = {
  watchers: WatchdogWatcherSummary;
  t: TranslateFunction;
};

export type WatchdogOnCallCardProps = {
  alert: WatchdogAlert;
  isAcknowledging: boolean;
  onAcknowledge: (id: string) => void;
  t: TranslateFunction;
};

export type WatchdogOnCallListProps = {
  data: WatchdogOnCall;
  acknowledgingId: string | null;
  onAcknowledge: (id: string) => void;
  t: TranslateFunction;
};

export type WatchdogPostureScoreProps = {
  posture: WatchdogPosture;
  onSelectMonth: (month: string) => void;
  t: TranslateFunction;
};

export type WatchdogExposurePanelProps = {
  exposure: WatchdogExposure;
  t: TranslateFunction;
};

export type WatchdogProbedCvesProps = {
  exploitWatch: WatchdogExploitWatch | null;
  t: TranslateFunction;
};

export type WatchdogDeploymentsProps = {
  deployments: WatchdogDeploymentImpact[];
  t: TranslateFunction;
};
