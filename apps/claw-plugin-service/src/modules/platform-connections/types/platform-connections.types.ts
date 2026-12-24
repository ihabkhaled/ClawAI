import type { RiskLevel } from '../../../common/enums/risk-level.enum';
import type { ToolPermission } from '../../../common/enums/tool-permission.enum';

/** One stored permission: for one tool (`toolName`) or for every tool of one risk class (`risk`). */
export type PermissionRule = {
  toolName: string | null;
  risk: RiskLevel | null;
  permission: ToolPermission;
  /** A tool-level ALWAYS only: the risk the tool had when it was allowed. Null or absent: not recorded. */
  grantedRisk?: RiskLevel | null;
};

/** A tool of a connected platform as the per-tool permissions screen lists it. */
export type ConnectionToolView = {
  name: string;
  title: string;
  risk: RiskLevel;
  permission: ToolPermission;
};

/** One connectable platform for one user. Never carries a credential, a token or a client secret. */
export type ConnectionView = {
  slug: string;
  name: string;
  iconKey: string;
  category: string;
  connected: boolean;
  /** A label for the signed-in account, when the sign-in knows one. Null today for pasted tokens. */
  accountLabel?: string;
  /** True when an admin has to register the sign-in app first. Only an admin is told; a user just does not see it as ready. */
  needsAdminSetup: boolean;
  /** The tools are listed after the user signs in: before that, `tools` is empty. */
  toolsAfterSignIn: boolean;
  /** Present for an install only when it is connected. */
  installId: string | null;
  tools: ConnectionToolView[];
};

export type PermissionChange =
  | { toolName: string; risk?: undefined; permission: ToolPermission; confirmDestructive: boolean }
  | {
      risk: RiskLevel;
      toolName?: undefined;
      permission: ToolPermission;
      confirmDestructive: boolean;
    };

export type ConnectableEntryRecord = {
  id: string;
  slug: string;
  category: string;
  iconKey: string;
  translations: unknown;
  manifest: unknown;
  disabledTools: string[];
};

export type OwnedInstallRecord = {
  installId: string;
  pluginId: string;
  slug: string;
  hasCredential: boolean;
  consents: Array<{ toolName: string; level: RiskLevel; confirmedDestructive: boolean }>;
  permissions: PermissionRule[];
  installTools: Array<{ name: string; title: string; riskLevel: RiskLevel }>;
};

/** One tool a model may be offered, from the manifest or from the user's own listed tools. */
export type OfferableTool = {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  riskLevel: RiskLevel;
};
