/**
 * Types for the "safe reproduction" subsystem.
 *
 * Given a finding that *might* be a real exploit attempt, this subsystem
 * tries to confirm or rule it out by replaying it against a throwaway,
 * network-isolated sandbox container — never against real production data
 * or the real production host. See `sandbox-runner.ts` for the hard safety
 * rule enforced on every run, and `prod-guard.ts` for what counts as
 * "resembles production".
 */

/** A single sanitized HTTP request captured off a suspicious finding, safe to replay. */
export interface SanitizedHttpRequest {
  method: string;
  path: string;
  /**
   * Host header / target host the ORIGINAL suspicious request named.
   * Informational only — the sandbox runner never dials this host, it only
   * ever talks to the throwaway container it creates. It exists so the
   * production guard can refuse a target that is secretly describing
   * production.
   */
  host: string;
  headers: Record<string, string>;
  body: string | null;
}

interface ReproductionTargetBase {
  /** Id of the `watchdog_findings` document this reproduction attempt is for. */
  findingId: string;
  /** Base image to boot the throwaway sandbox from. Must never be a real prod image. */
  sandboxImage: string;
  /** Disposable credentials/config injected into the sandbox only — never real prod secrets. */
  sandboxEnv: Record<string, string>;
}

/** Replay a sanitized HTTP request against an isolated sandbox container. */
export interface HttpReplayTarget extends ReproductionTargetBase {
  kind: 'http-replay';
  request: SanitizedHttpRequest;
}

/** Replay a suspicious MCP tool call against an isolated sandbox container. */
export interface McpToolCallReplayTarget extends ReproductionTargetBase {
  kind: 'mcp-tool-call-replay';
  /** Endpoint/host the original suspicious call named — informational only, see above. */
  host: string;
  toolName: string;
  sanitizedArgs: Record<string, unknown>;
}

/**
 * A finding whose type cannot be meaningfully reproduced in a sandbox (for
 * example an auth-failure burst against a service we don't own a safe clone
 * of). Carrying this explicitly — rather than omitting it or forcing a fake
 * attempt — is what lets callers build targets uniformly without ever
 * fabricating a verdict for a case that genuinely has none.
 */
export interface NotReproducibleTarget {
  kind: 'not-reproducible';
  findingId: string;
  reason: string;
}

export type ReproductionTarget = HttpReplayTarget | McpToolCallReplayTarget | NotReproducibleTarget;

/** The subset of `ReproductionTarget` that actually runs something (excludes `not-reproducible`). */
export type RunnableReproductionTarget = HttpReplayTarget | McpToolCallReplayTarget;

export interface ReproductionResult {
  /**
   * `true`  = the suspected vulnerability actually triggered in the sandbox.
   * `false` = it did not trigger, OR the attempt was refused, OR it errored.
   * `null`  = this finding type isn't safely reproducible; no attempt was made.
   */
  reproduced: boolean | null;
  evidence: string;
}
