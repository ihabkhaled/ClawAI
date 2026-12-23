export enum PlatformPublishOutcome {
  /** Probed without a credential, its tools were read and the entry is live. */
  PUBLISHED = 'PUBLISHED',
  /** The server answered but wants a sign-in first: live, with tools read per user after sign-in. */
  PUBLISHED_SIGN_IN_ONLY = 'PUBLISHED_SIGN_IN_ONLY',
  /** Would be published (dry run). */
  READY = 'READY',
  /** Needs an admin OAuth app first. */
  NEEDS_ADMIN_APP = 'NEEDS_ADMIN_APP',
  /** The server did not answer in a usable way; nothing changed. */
  PROBE_FAILED = 'PROBE_FAILED',
  /** An admin rule (allow/deny) or the address guard refused it. */
  BLOCKED = 'BLOCKED',
  /** Answered with no usable tool and no sign-in to blame; nothing changed. */
  NO_TOOLS = 'NO_TOOLS',
}

export type PlatformPublishRow = {
  slug: string;
  outcome: PlatformPublishOutcome;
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
