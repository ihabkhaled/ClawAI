import { type RiskLevel } from '../../../common/enums/risk-level.enum';

export type ToolShape = {
  title: string;
  riskLevel: RiskLevel;
  inputSchema: Record<string, unknown>;
  /** Absent or null: the tool never chose one, so the admin setting `call.timeoutMs` applies. */
  timeoutMs?: number | null;
  maxResultBytes: number | null;
};
