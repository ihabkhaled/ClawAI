import { type InstallToolsOutcomeKind } from '../../../common/enums/install-tools-outcome-kind.enum';
import { type RiskLevel } from '../../../common/enums/risk-level.enum';

export type InstallToolsOutcome =
  | { kind: InstallToolsOutcomeKind.STORED; stored: number; skipped: number; revoked: number }
  | { kind: InstallToolsOutcomeKind.NO_USABLE_TOOLS; skipped: number }
  | { kind: InstallToolsOutcomeKind.NOT_SIGNED_IN }
  | { kind: InstallToolsOutcomeKind.UNAVAILABLE };

/** One tool a user's own connection listed, as it is written for that install. */
export type InstallToolWrite = {
  name: string;
  localName: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  schemaHash: string;
  riskLevel: RiskLevel;
};

/** The result of one tool-list read: the tools, or the reason there are none. */
export type InstallDiscoveryResult = InstallToolsOutcomeKind.NOT_SIGNED_IN | null;
