import type { WatchdogSeverity } from '../../shared/event-bus';
import type { EXPOSURE_CATEGORIES } from './exposure.constants';

export type ExposureCategory = (typeof EXPOSURE_CATEGORIES)[number];

export type ExposureIssueKind =
  | 'exposure-port-open'
  | 'exposure-file'
  | 'exposure-header'
  | 'exposure-tls'
  | 'exposure-unreachable';

export interface ExposureIssue {
  /** Stable across runs: how a new problem is told apart from one already reported. */
  id: string;
  kind: ExposureIssueKind;
  category: ExposureCategory;
  severity: Exclude<WatchdogSeverity, 'info'>;
  /** The port, header, path or protocol it is about. */
  subject: string;
  summary: string;
}

export interface ExposureTlsFacts {
  protocol: string | null;
  expiresAt: string | null;
  /** Why the certificate was refused; null when it was accepted. */
  error: string | null;
}

export interface ExposureReport {
  hostname: string;
  checkedAt: string;
  openPorts: number[];
  tls: ExposureTlsFacts | null;
  issues: ExposureIssue[];
  /** Parts that could not be checked this time: their earlier issues are kept, never called fixed. */
  inconclusive: ExposureCategory[];
}

export interface ExposureResponse {
  status: number;
  headers: Readonly<Record<string, string>>;
  /** The first bytes only. */
  body: string;
}

/** The network, behind one seam so tests never open a socket. */
export interface ExposureProbes {
  isPortOpen(hostname: string, port: number): Promise<boolean>;
  handshake(hostname: string): Promise<ExposureTlsFacts>;
  /** True when the server still completes a TLS 1.0 or 1.1 handshake. */
  acceptsLegacyTls(hostname: string): Promise<boolean>;
  get(hostname: string, path: string): Promise<ExposureResponse>;
}

export interface ExposureStore {
  load(): Promise<ExposureReport | null>;
  save(report: ExposureReport): Promise<void>;
}
