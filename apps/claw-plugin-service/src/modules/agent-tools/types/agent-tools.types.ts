import type { RiskLevel } from '../../../common/enums/risk-level.enum';
import type { PermissionRule } from '../../platform-connections/types/platform-connections.types';
import type { InstallToolRecord } from '../../runtime/types/target-record.types';

export enum AgentSourceKind {
  PLUGIN = 'PLUGIN',
  SERVER = 'SERVER',
}

/**
 * Why a source offers the tools it does. `READY` means a call can be tried now; every other value
 * says what the user has to do or wait for, in a code the extension turns into its own words.
 */
export enum AgentSourceState {
  READY = 'READY',
  NOT_CONNECTED = 'NOT_CONNECTED',
  DISABLED = 'DISABLED',
  NEEDS_REVIEW = 'NEEDS_REVIEW',
  UNAVAILABLE = 'UNAVAILABLE',
}

/** One tool, as the coding agent offers it to its model. Names and text are cleaned, never trusted. */
export type AgentToolView = {
  /** The tool's own name inside its source: the `toolName` of POST /plugins/invoke. */
  name: string;
  /** `plugin_<slug>_<tool>`: stable and unique across the answer. */
  nativeName: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  riskLevel: RiskLevel;
  /** True when a call can be tried now (the source is ready). */
  connected: boolean;
};

/** An installed catalog plugin or one of the caller's own MCP servers. */
export type AgentSourceView = {
  kind: AgentSourceKind;
  /** `installId` of POST /plugins/invoke for a PLUGIN, `serverId` for a SERVER. */
  id: string;
  slug: string;
  name: string;
  state: AgentSourceState;
  connected: boolean;
  tools: AgentToolView[];
};

export type AgentToolsView = {
  /** False when the caller's plan has no plugins: no sources, nothing to connect. */
  planAllowed: boolean;
  sources: AgentSourceView[];
  /** Paths in the web app, joined by the extension to the site address it trusts. */
  connectPath: string;
  serversPath: string;
};

/** What the list needs of one install. */
export type AgentInstallRecord = {
  installId: string;
  enabled: boolean;
  slug: string;
  catalogStatus: string;
  globallyEnabled: boolean;
  manifest: unknown;
  disabledTools: string[];
  hasCredential: boolean;
  /** The user's per-tool and per-risk permissions. A tool set to NEVER is not offered. */
  permissions?: PermissionRule[];
  /** The tools this user's own connection listed, for an entry that lists them after sign-in. */
  installTools?: InstallToolRecord[];
};

/** One tool as a source stores it, before it is cleaned for the agent. */
export type AgentToolInput = {
  name: string;
  title: string;
  description: string;
  inputSchema: unknown;
  riskLevel: RiskLevel;
};
