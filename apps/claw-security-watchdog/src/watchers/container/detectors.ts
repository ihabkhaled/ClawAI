import type { ContainerFinding, ContainerSummary } from './types';

/**
 * An unexpected container running at all — a name/service not on the known
 * allow-list. This is the only detector that reaches 'confirmed-threat':
 * everything else is a judgment call about one of our own known
 * containers; this one is "something is running that has no business
 * being here at all".
 */
export function detectUnknownContainer(
  container: ContainerSummary,
  knownComposeServices: ReadonlySet<string>,
): ContainerFinding | null {
  if (knownComposeServices.has(container.composeService)) return null;

  return {
    kind: 'unknown-container',
    severity: 'confirmed-threat',
    containerId: container.id,
    containerName: container.name,
    composeService: container.composeService,
    summary: `Unexpected container "${container.name}" (resolved service "${container.composeService}") is not on the known-service list.`,
    evidence: { image: container.image, state: container.state, status: container.status },
  };
}

/**
 * One of our own backend-service containers running as root when it is not
 * on the root-allowed list (docs/08-runtime-devops/docker-guide.md). Never
 * applied to third-party/vendor containers (postgres, redis, nginx, ...) —
 * their own root conventions aren't ours to police.
 */
export function detectRootProcess(
  container: ContainerSummary,
  backendComposeServices: ReadonlySet<string>,
  rootAllowedComposeServices: ReadonlySet<string>,
): ContainerFinding | null {
  if (!backendComposeServices.has(container.composeService)) return null;
  if (!container.runningAsRoot) return null;
  if (rootAllowedComposeServices.has(container.composeService)) return null;

  return {
    kind: 'root-process',
    severity: 'suspicious',
    containerId: container.id,
    containerName: container.name,
    composeService: container.composeService,
    summary: `Container "${container.name}" (service "${container.composeService}") is running as root, which is not on the root-allowed list.`,
    evidence: { user: container.user },
  };
}

/**
 * Too many restarts too close together — restart-count bookkeeping (what
 * counts as "too many/too close") lives in `RestartTracker`; this function
 * just applies the threshold so it stays trivially unit-testable.
 */
export function detectCrashLoop(
  container: ContainerSummary,
  restartsInWindow: number,
  restartThreshold: number,
): ContainerFinding | null {
  if (restartsInWindow < restartThreshold) return null;

  return {
    kind: 'crash-loop',
    severity: 'suspicious',
    containerId: container.id,
    containerName: container.name,
    composeService: container.composeService,
    summary: `Container "${container.name}" (service "${container.composeService}") restarted ${restartsInWindow} times recently — possible crash loop.`,
    evidence: {
      restartCount: container.restartCount,
      restartsInWindow,
      state: container.state,
      status: container.status,
    },
  };
}

export interface ResourceSpikeCheck {
  metric: 'cpu' | 'memory';
  current: number;
  mean: number;
  stddev: number;
  sampleCount: number;
}

export interface ResourceSpikeThresholds {
  resourceBaselineMinSamples: number;
  resourceSpikeStddevMultiplier: number;
  resourceSpikeMinCpuPercent: number;
  resourceSpikeMinMemBytes: number;
}

/**
 * CPU or memory usage far outside the container's own recent baseline.
 * Self-relative on purpose (there is no one safe absolute number across
 * services as different as `ollama-service` and `health-service`) but
 * gated by an absolute floor so an idle container's baseline noise (e.g.
 * 0.1% CPU drifting to 0.3%) never trips it.
 */
export function detectResourceSpike(
  container: ContainerSummary,
  checks: readonly ResourceSpikeCheck[],
  thresholds: ResourceSpikeThresholds,
): ContainerFinding | null {
  for (const check of checks) {
    if (check.sampleCount < thresholds.resourceBaselineMinSamples) continue;

    const floor =
      check.metric === 'cpu'
        ? thresholds.resourceSpikeMinCpuPercent
        : thresholds.resourceSpikeMinMemBytes;
    if (check.current < floor) continue;

    // max(...) guards against a near-zero stddev baseline (a container that
    // has been perfectly flat) making every tiny wobble look like a spike.
    const threshold = Math.max(
      check.mean + thresholds.resourceSpikeStddevMultiplier * check.stddev,
      check.mean * 1.5,
      floor,
    );
    if (check.current <= threshold) continue;

    return {
      kind: 'resource-spike',
      severity: 'suspicious',
      containerId: container.id,
      containerName: container.name,
      composeService: container.composeService,
      summary: `Container "${container.name}" (service "${container.composeService}") ${check.metric} usage (${check.current.toFixed(2)}) is far outside its normal baseline (mean ${check.mean.toFixed(2)}, stddev ${check.stddev.toFixed(2)}).`,
      evidence: {
        metric: check.metric,
        current: check.current,
        mean: check.mean,
        stddev: check.stddev,
        sampleCount: check.sampleCount,
      },
    };
  }

  return null;
}
