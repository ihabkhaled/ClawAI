/** One tool call, metadata only: never arguments, results, previews, conversation or message ids. */
export interface ActivityInvocationView {
  id: string;
  at: string;
  serverId: string | null;
  serverName: string | null;
  targetKind: 'SERVER' | 'CATALOG';
  /** Host only (no path, query or credentials). Null for a catalog or built-in call. */
  urlHost: string | null;
  transport: string | null;
  toolName: string;
  riskLevel: string;
  outcome: string;
  errorCode: string | null;
  durationMs: number | null;
  userHash: string;
}

/** One registered user MCP server, metadata only: never the URL path, the credential or the tool schemas. */
export interface ActivityServerView {
  id: string;
  at: string;
  name: string;
  urlHost: string;
  transport: string;
  status: string;
  authKind: string;
  userHash: string;
}

export interface ActivityFeedView {
  invocations: ActivityInvocationView[];
  servers: ActivityServerView[];
  invocationsCursor: string | null;
  serversCursor: string | null;
}

/** The rows the repository returns; the service maps them to the views above. */
export interface InvocationFeedRow {
  id: string;
  userId: string;
  serverId: string | null;
  toolName: string;
  riskLevel: string;
  status: string;
  errorCode: string | null;
  durationMs: number | null;
  createdAt: Date;
}

export interface ServerFeedRow {
  id: string;
  ownerUserId: string;
  name: string;
  urlHost: string;
  status: string;
  authKind: string;
  createdAt: Date;
}

export interface ServerLookupRow {
  id: string;
  name: string;
  urlHost: string;
}

export interface FeedCursor {
  at: Date;
  id: string;
}
