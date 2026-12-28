import type { ReactNode } from 'react';

import type { WatchdogAttackResult } from '@/enums/watchdog-attack-result.enum';
import type { WatchdogEvidenceMatchReason } from '@/enums/watchdog-evidence-match.enum';
import type { WatchdogEvidenceReason } from '@/enums/watchdog-evidence-reason.enum';
import type { WatchdogEvidenceState } from '@/enums/watchdog-evidence-state.enum';
import type { WatchdogOutcomeGroup } from '@/enums/watchdog-outcome-group.enum';

import type { TranslateFunction } from './i18n.types';
import type { WatchdogAlert, WatchdogLoadError } from './security-watchdog.types';

export type WatchdogEvidenceMatch = { category: string; part: string; pattern: string };

/** The request behind an alert. Its text fields were typed by the attacker: shown as plain text only. */
export type WatchdogAlertEvidence = {
  method: string | null;
  path: string | null;
  status: number | null;
  bytesSent: number | null;
  userAgent: string | null;
  referer: string | null;
  logFile: string | null;
  line: string | null;
  matches: WatchdogEvidenceMatch[];
  requestId?: string;
  upstream?: string;
  host?: string;
  /** The scanning tool the user agent names. */
  scanner?: string;
};

/** The statement a database watcher caught. All three fields were typed by the attacker. */
export type WatchdogAlertQuery = {
  database: string | null;
  statement: string;
  matchedPatterns: string[];
};

/** One event from the alert's source. Every text field was typed by the attacker: plain text only. */
export type WatchdogAlertTimelineEntry = {
  at: string;
  domain: string;
  severity: string;
  summary: string;
  line: string | null;
};

/** Written by the service, in English. */
export type WatchdogAlertGuidance = {
  title: string;
  meaning: string;
  falsePositives: string;
  check: string;
  escalate: string;
};

export type WatchdogBan = { at: string; jail: string };

export type WatchdogAlertContext = {
  windowHours: number | null;
  relatedAlerts: number | null;
  relatedEvents: number | null;
  bans: WatchdogBan[];
  signedInAt: string | null;
  adminAccessAt: string | null;
};

/** One saved log line: the safe fields only. Values may be forged by an intruder: plain text. */
export type WatchdogLogRow = {
  time: string;
  service: string;
  level: string;
  match: WatchdogEvidenceMatchReason | null;
  status: number | null;
  method: string | null;
  route: string | null;
  requestId: string | null;
  userId: string | null;
  username: string | null;
  email: string | null;
  ip: string | null;
  code: string | null;
  statement: string | null;
};

export type WatchdogLogEvidence = {
  state: WatchdogEvidenceState;
  reason: WatchdogEvidenceReason | null;
  collectedAt: string | null;
  truncated: boolean;
  rows: WatchdogLogRow[];
};

export type WatchdogLogSource = { service: string; rows: WatchdogLogRow[] };

/** `GET /admin/watchdog/alerts/:id`. A null part is one the service does not have. */
export type WatchdogAlertDetailData = {
  alert: WatchdogAlert;
  evidence: WatchdogAlertEvidence | null;
  /** The caught query; null (or absent) for every alert that is not a database alert. */
  query?: WatchdogAlertQuery | null;
  guidance: WatchdogAlertGuidance | null;
  context: WatchdogAlertContext | null;
  /** Events from the alert's source, newest first; absent for a service that does not send them. */
  timeline?: WatchdogAlertTimelineEntry[];
  /** Log lines saved around the alert; absent for a service that does not send them. */
  logEvidence?: WatchdogLogEvidence | null;
};

export type WatchdogAlertDetailController = {
  data: WatchdogAlertDetailData | null;
  isLoading: boolean;
  isError: boolean;
  error: WatchdogLoadError | null;
  retry: () => void;
  copy: (text: string) => void;
};

export type WatchdogDetailField = { label: string; value: string };

export type WatchdogOutcomeTile = { group: WatchdogOutcomeGroup; count: number; href: string };

export type WatchdogOutcomeSummary = {
  items: WatchdogOutcomeTile[];
  isLoading: boolean;
  isError: boolean;
};

export type WatchdogResultPillProps = {
  result: WatchdogAttackResult;
  t: TranslateFunction;
};

export type WatchdogOutcomePillProps = {
  outcome: string | null | undefined;
  /** The event or alert kind: a successful kind is proof whatever the outcome says. */
  kind?: string | null | undefined;
  /** False for a total over many events, where one result would hide the others. */
  withResult?: boolean;
  t: TranslateFunction;
  /** False inside the glossary itself, where a link to it would lead nowhere. */
  withHelp?: boolean;
};

export type WatchdogGlossaryLinkProps = {
  /** What the link explains, read out before the help text. */
  label: string;
  /** The pill to wrap; a question mark when absent. */
  children?: ReactNode;
  t: TranslateFunction;
};

export type WatchdogDetailSectionProps = {
  title: string;
  fields?: readonly WatchdogDetailField[];
  children?: ReactNode;
};

export type WatchdogAlertRequestProps = {
  alert: WatchdogAlert;
  data: WatchdogAlertDetailData;
  t: TranslateFunction;
};

export type WatchdogAlertContextProps = {
  context: WatchdogAlertContext | null;
  t: TranslateFunction;
};

export type WatchdogAlertTimelineProps = {
  timeline: readonly WatchdogAlertTimelineEntry[] | null | undefined;
  t: TranslateFunction;
};

export type WatchdogAlertEvidenceProps = {
  logEvidence: WatchdogLogEvidence | null | undefined;
  t: TranslateFunction;
};

export type WatchdogEvidenceRowProps = { row: WatchdogLogRow; t: TranslateFunction };

export type WatchdogAlertGuidanceProps = {
  guidance: WatchdogAlertGuidance | null;
  t: TranslateFunction;
};

export type WatchdogAlertActionsProps = {
  data: WatchdogAlertDetailData;
  source: string | null;
  onCopy: (text: string) => void;
  t: TranslateFunction;
};
