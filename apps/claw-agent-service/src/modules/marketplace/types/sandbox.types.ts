export type SandboxStatus = 'OK' | 'BLOCKED' | 'TIMEOUT' | 'ERROR';

export type StaticAnalysisFindingSeverity = 'low' | 'medium' | 'high' | 'critical';

export type StaticAnalysisFinding = {
  stepId: string;
  severity: StaticAnalysisFindingSeverity;
  code: string;
  message: string;
};

/**
 * A banned shape: a RegExp, or a linear check carrying the text of the pattern
 * it replaced (findings print `source`).
 */
export type BannedPattern = {
  readonly source: string;
  readonly test: (text: string) => boolean;
};

export type SandboxResult = {
  status: SandboxStatus;
  durationMs: number;
  staticFindings: StaticAnalysisFinding[];
  runtimeFindings: StaticAnalysisFinding[];
  error?: string;
};
