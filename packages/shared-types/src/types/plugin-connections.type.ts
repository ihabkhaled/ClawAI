/** How risky one platform tool is. The server never lowers a tool's risk. */
export type PluginConnectionRisk = 'READ' | 'WRITE' | 'DESTRUCTIVE';

/** What the user decided for one tool: ask each time, allow always, or never offer it. */
export type PluginConnectionPermission = 'ASK' | 'ALWAYS' | 'NEVER';

/** A tool of a connected platform as the per-tool permissions screen lists it. */
export type ConnectionToolView = {
  name: string;
  title: string;
  risk: PluginConnectionRisk;
  permission: PluginConnectionPermission;
};

/** One connectable platform for one user (`GET /plugins/connections`). Never carries a credential or a token. */
export type ConnectionView = {
  slug: string;
  name: string;
  iconKey: string;
  category: string;
  connected: boolean;
  /** A label for the signed-in account, when the sign-in knows one. */
  accountLabel?: string;
  /** True when an admin has to register the sign-in app first. */
  needsAdminSetup: boolean;
  /** The tools are listed after the user signs in: before that, `tools` is empty. */
  toolsAfterSignIn: boolean;
  /** Present for an install only when it is connected. */
  installId: string | null;
  tools: ConnectionToolView[];
};

/** How reading one platform's tools with the user's own sign-in ended. */
export type InstallToolsOutcome =
  | { kind: 'STORED'; stored: number; skipped: number; revoked: number }
  /** Signed in and the server answered, but none of its tools can be offered (names, schemas or the cap). */
  | { kind: 'NO_USABLE_TOOLS'; skipped: number }
  | { kind: 'NOT_SIGNED_IN' }
  | { kind: 'UNAVAILABLE' };

/** How one platform fared in the admin's "check and publish all ready platforms" run. */
export type PlatformPublishOutcomeKind =
  | 'PUBLISHED'
  | 'PUBLISHED_SIGN_IN_ONLY'
  | 'READY'
  | 'NEEDS_ADMIN_APP'
  | 'PROBE_FAILED'
  | 'BLOCKED'
  | 'NO_TOOLS';

export type PlatformPublishRow = {
  slug: string;
  outcome: PlatformPublishOutcomeKind;
  toolCount: number;
  /** A short code, never raw server text. */
  reason: string | null;
};

export type PlatformPublishResult = {
  dryRun: boolean;
  checked: number;
  published: number;
  signInOnly: number;
  notReady: number;
  failed: number;
  /** Ready platforms this run did not reach (the per-run cap); run it again. */
  remaining: number;
  rows: PlatformPublishRow[];
};
