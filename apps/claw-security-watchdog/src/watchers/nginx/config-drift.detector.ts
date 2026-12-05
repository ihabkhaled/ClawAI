import { hashConfigContent } from './config-source';
import type { NginxFinding } from './types';

export interface ConfigDriftDetectorOptions {
  /** Consecutive drift detections on the same file before escalating to 'confirmed-threat'. */
  configDriftConfirmAfterChecks: number;
}

interface DriftState {
  consecutiveDriftChecks: number;
}

/**
 * Compares the committed (git/deploy-root) copy of an nginx config file against what the running
 * container actually serves it (fetched separately via `docker exec`), per
 * `docs/11-runbooks/runbook-nginx-stale-config.md`: a single-file bind mount keeps an old,
 * unlinked inode after a deploy replaces the host file, so the host copy and the git checkout can
 * both already be correct while the container still serves a stale config for weeks.
 *
 * A single mismatch is 'suspicious' — it can be a reload briefly in flight. The same file still
 * mismatching `configDriftConfirmAfterChecks` checks in a row is 'confirmed-threat': a transient
 * reload race does not survive multiple checks, a stuck bind mount does.
 */
export class ConfigDriftDetector {
  private readonly stateByFile = new Map<string, DriftState>();

  constructor(private readonly options: ConfigDriftDetectorOptions) {}

  observe(
    fileKey: string,
    committedContent: string | null,
    runningContent: string | null,
  ): NginxFinding | null {
    if (committedContent === null || runningContent === null) {
      return this.unavailableFinding(fileKey, committedContent, runningContent);
    }

    const committedHash = hashConfigContent(committedContent);
    const runningHash = hashConfigContent(runningContent);

    if (committedHash === runningHash) {
      this.stateByFile.delete(fileKey);
      return null;
    }

    const state = this.stateByFile.get(fileKey) ?? { consecutiveDriftChecks: 0 };
    state.consecutiveDriftChecks += 1;
    this.stateByFile.set(fileKey, state);

    if (state.consecutiveDriftChecks >= this.options.configDriftConfirmAfterChecks) {
      return {
        severity: 'confirmed-threat',
        kind: 'config-drift-confirmed',
        source: fileKey,
        summary: `nginx config drift on "${fileKey}" persisted across ${state.consecutiveDriftChecks} checks — the running container is serving a different config than the committed copy (stale bind mount or out-of-band edit)`,
        evidence: {
          committedHash,
          runningHash,
          consecutiveDriftChecks: state.consecutiveDriftChecks,
        },
      };
    }

    return {
      severity: 'suspicious',
      kind: 'config-drift',
      source: fileKey,
      summary: `nginx config drift on "${fileKey}": the running container's config does not match the committed copy`,
      evidence: {
        committedHash,
        runningHash,
        consecutiveDriftChecks: state.consecutiveDriftChecks,
      },
    };
  }

  private unavailableFinding(
    fileKey: string,
    committedContent: string | null,
    runningContent: string | null,
  ): NginxFinding | null {
    if (committedContent !== null && runningContent !== null) return null;
    const unavailableSide = committedContent === null ? 'committed' : 'running';
    return {
      severity: 'suspicious',
      kind: 'config-source-unavailable',
      source: fileKey,
      summary: `Could not read the ${unavailableSide} copy of nginx config "${fileKey}"; drift cannot be checked this cycle`,
      evidence: { unavailableSide },
    };
  }
}
