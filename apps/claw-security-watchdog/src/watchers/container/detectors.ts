import { isDeployLeftover, isRecreateTempName } from './docker-snapshot';
import type { ContainerFinding, ContainerFindingKind, ContainerSummary } from './types';

/** The allow-lists and limits the pure detectors read; a subset of `ContainerWatcherConfig`. */
export interface ContainerPolicy {
  knownComposeServices: ReadonlySet<string>;
  backendComposeServices: ReadonlySet<string>;
  rootAllowedComposeServices: ReadonlySet<string>;
  privilegedAllowedComposeServices: ReadonlySet<string>;
  hostNetworkAllowedComposeServices: ReadonlySet<string>;
  sensitiveMountAllowedComposeServices: ReadonlySet<string>;
  expectedBackendImagePrefixes: readonly string[];
  crashLoopRestartThreshold: number;
}

function finding(
  container: ContainerSummary,
  kind: ContainerFindingKind,
  severity: ContainerFinding['severity'],
  summary: string,
  evidence: Record<string, unknown>,
  discriminator = '',
): ContainerFinding {
  return {
    kind,
    severity,
    containerId: container.id,
    containerName: container.name,
    composeService: container.composeService,
    dedupeKey: discriminator === '' ? kind : `${kind}:${discriminator}`,
    summary,
    evidence,
  };
}

/** The nightly crawler-range refresh (infra/host/refresh-crawler-ranges.sh) runs a throwaway Node container. */
const CRAWLER_REFRESH_NAME = 'claw-crawler-ranges-refresh';
const CRAWLER_REFRESH_IMAGE = /^node:[a-z0-9.]+-alpine$/;

function isCrawlerRefreshJob(container: ContainerSummary): boolean {
  return container.name === CRAWLER_REFRESH_NAME && CRAWLER_REFRESH_IMAGE.test(container.image);
}

/**
 * A container whose service is not on the allow-list: a threat, except what looks like the leftover of
 * an interrupted deploy, which is still reported but waits for the digest.
 */
export function detectUnknownContainer(
  container: ContainerSummary,
  policy: ContainerPolicy,
): ContainerFinding | null {
  if (policy.knownComposeServices.has(container.composeService)) return null;
  if (isCrawlerRefreshJob(container)) return null;
  const leftover = isDeployLeftover(container.name, container.image, policy.knownComposeServices);
  return finding(
    container,
    'unknown-container',
    leftover ? 'suspicious' : 'confirmed-threat',
    leftover
      ? `Container "${container.name}" still has the temporary name a deploy gives it. It runs the expected image; check the deploy finished.`
      : `Unexpected container "${container.name}" (resolved service "${container.composeService}") is not on the known-service list.`,
    { image: container.image, state: container.state, status: container.status },
  );
}

/** One of our own backend containers running as root when it is not on the root-allowed list. */
export function detectRootProcess(
  container: ContainerSummary,
  policy: ContainerPolicy,
): ContainerFinding | null {
  if (!policy.backendComposeServices.has(container.composeService)) return null;
  if (!container.runningAsRoot) return null;
  if (policy.rootAllowedComposeServices.has(container.composeService)) return null;
  return finding(
    container,
    'root-process',
    'suspicious',
    `Container "${container.name}" (service "${container.composeService}") is running as root, which is not on the root-allowed list.`,
    { user: container.user },
  );
}

export function detectPrivileged(
  container: ContainerSummary,
  policy: ContainerPolicy,
): ContainerFinding | null {
  if (!container.privileged) return null;
  if (policy.privilegedAllowedComposeServices.has(container.composeService)) return null;
  return finding(
    container,
    'privileged-container',
    'confirmed-threat',
    `Container "${container.name}" runs privileged: it has full access to the host.`,
    { image: container.image },
  );
}

export function detectHostNetwork(
  container: ContainerSummary,
  policy: ContainerPolicy,
): ContainerFinding | null {
  if (container.networkMode.toLowerCase() !== 'host') return null;
  if (policy.hostNetworkAllowedComposeServices.has(container.composeService)) return null;
  return finding(
    container,
    'host-network',
    'suspicious',
    `Container "${container.name}" uses the host network namespace.`,
    { networkMode: container.networkMode },
  );
}

const DOCKER_SOCKET_NAMES: ReadonlySet<string> = new Set(['docker.sock', 'podman.sock']);
const SENSITIVE_PREFIXES: readonly string[] = [
  '/etc',
  '/root',
  '/proc',
  '/sys',
  '/boot',
  '/dev',
  '/var/lib/docker',
  '/var/run/docker',
  '/run/docker',
];

function normalizePath(source: string): string {
  const trimmed = source.trim().replace(/\/+$/, '');
  return trimmed === '' ? '/' : trimmed;
}

function isSensitivePath(source: string): boolean {
  return SENSITIVE_PREFIXES.some((prefix) => source === prefix || source.startsWith(`${prefix}/`));
}

/** The data directory of one named volume, as docker reports an ordinary volume mount. */
const VOLUME_DATA_DIR = /^\/var\/lib\/docker\/volumes\/[A-Za-z0-9][A-Za-z0-9_.-]*\/_data$/;

/** Host binds the compose files declare on purpose. Each is normal ONLY read-only, for that one service. */
const INTENDED_READ_ONLY_BINDS: ReadonlyMap<string, string> = new Map([
  ['nginx', '/etc/letsencrypt'],
  ['log-shipper', '/var/lib/docker/containers'],
]);

function isIntendedReadOnlyBind(container: ContainerSummary, source: string, rw: boolean): boolean {
  const service = container.composeService;
  if (rw || INTENDED_READ_ONLY_BINDS.get(service) !== source) return false;
  const name = isRecreateTempName(container.name)
    ? container.name.slice(container.name.indexOf('_') + 1)
    : container.name;
  return name.replace(/-\d+$/, '') === `claw-${service}`;
}

/**
 * Dangerous bind mounts: the docker socket and the host root are escape-grade (confirmed-threat);
 * other sensitive host paths (/etc, /root, /proc, /sys, /boot, /dev, docker's data dir) are
 * suspicious. Returns one finding per mount.
 */
export function detectDangerousMounts(
  container: ContainerSummary,
  policy: ContainerPolicy,
): ContainerFinding[] {
  if (policy.sensitiveMountAllowedComposeServices.has(container.composeService)) return [];
  const findings: ContainerFinding[] = [];
  for (const mount of container.mounts) {
    const source = normalizePath(mount.source);
    const base = source.split('/').pop() ?? '';
    const evidence = { source, destination: mount.destination, rw: mount.rw };
    if (DOCKER_SOCKET_NAMES.has(base)) {
      findings.push(
        finding(
          container,
          'docker-socket-mount',
          'confirmed-threat',
          `Container "${container.name}" mounts the container-engine socket ${source}: whoever controls it controls the host.`,
          evidence,
          source,
        ),
      );
    } else if (source === '/') {
      findings.push(
        finding(
          container,
          'host-root-mount',
          'confirmed-threat',
          `Container "${container.name}" mounts the whole host filesystem (/) at ${mount.destination}.`,
          evidence,
          mount.destination,
        ),
      );
    } else if (
      isSensitivePath(source) &&
      !VOLUME_DATA_DIR.test(source) &&
      !isIntendedReadOnlyBind(container, source, mount.rw)
    ) {
      findings.push(
        finding(
          container,
          'sensitive-mount',
          'suspicious',
          `Container "${container.name}" mounts the sensitive host path ${source}${mount.rw ? ' read-write' : ''}.`,
          evidence,
          source,
        ),
      );
    }
  }
  return findings;
}

function repositoryName(image: string): string {
  const withoutDigest = image.split('@')[0] ?? image;
  const lastSegment = withoutDigest.split('/').pop() ?? withoutDigest;
  return (lastSegment.split(':')[0] ?? lastSegment).toLowerCase();
}

/** A backend service whose image repository does not look like one we build (default prefix `claw`). */
export function detectUnexpectedImage(
  container: ContainerSummary,
  policy: ContainerPolicy,
): ContainerFinding | null {
  if (!policy.backendComposeServices.has(container.composeService)) return null;
  if (policy.expectedBackendImagePrefixes.length === 0) return null;
  const repository = repositoryName(container.image);
  if (
    policy.expectedBackendImagePrefixes.some((prefix) =>
      repository.startsWith(prefix.toLowerCase()),
    )
  ) {
    return null;
  }
  return finding(
    container,
    'unexpected-image',
    'suspicious',
    `Backend service "${container.composeService}" runs image "${container.image}", which is not one of our builds.`,
    { image: container.image, expectedPrefixes: policy.expectedBackendImagePrefixes },
  );
}

/** `restartsInWindow` comes from the `RestartTracker` (restartCount growth between snapshots). */
export function detectCrashLoop(
  container: ContainerSummary,
  restartsInWindow: number,
  policy: ContainerPolicy,
): ContainerFinding | null {
  if (restartsInWindow < policy.crashLoopRestartThreshold) return null;
  return finding(
    container,
    'crash-loop',
    'suspicious',
    `Container "${container.name}" (service "${container.composeService}") restarted ${restartsInWindow} times recently: possible crash loop.`,
    {
      restartCount: container.restartCount,
      restartsInWindow,
      state: container.state,
      status: container.status,
      exitCode: container.exitCode,
    },
  );
}

export function detectOomKilled(container: ContainerSummary): ContainerFinding | null {
  if (!container.oomKilled) return null;
  return finding(
    container,
    'oom-killed',
    'suspicious',
    `Container "${container.name}" was killed for running out of memory (OOM).`,
    { restartCount: container.restartCount, state: container.state, exitCode: container.exitCode },
  );
}

export function detectUnhealthy(container: ContainerSummary): ContainerFinding | null {
  if (container.health !== 'unhealthy') return null;
  return finding(
    container,
    'unhealthy',
    'suspicious',
    `Container "${container.name}" fails its health check.`,
    { status: container.status, state: container.state },
  );
}

/**
 * A known container that is not running: exited with a failure code, dead, or paused. A clean
 * exit (code 0) is a finished one-shot job, never reported.
 */
export function detectNotRunning(
  container: ContainerSummary,
  policy: ContainerPolicy,
): ContainerFinding | null {
  if (!policy.knownComposeServices.has(container.composeService)) return null;
  const failedExit = container.state === 'exited' && container.exitCode !== 0;
  if (!failedExit && container.state !== 'dead' && container.state !== 'paused') return null;
  return finding(
    container,
    'not-running',
    'suspicious',
    `Container "${container.name}" is ${container.state}${container.exitCode === null ? '' : ` (exit code ${container.exitCode})`} and should be running.`,
    { state: container.state, exitCode: container.exitCode, status: container.status },
  );
}

/** Every per-container detector except crash-loop (it needs restart history) and missing-container. */
export function detectContainerFindings(
  container: ContainerSummary,
  restartsInWindow: number,
  policy: ContainerPolicy,
): ContainerFinding[] {
  const single: Array<ContainerFinding | null> = [
    detectUnknownContainer(container, policy),
    detectRootProcess(container, policy),
    detectPrivileged(container, policy),
    detectHostNetwork(container, policy),
    detectUnexpectedImage(container, policy),
    detectCrashLoop(container, restartsInWindow, policy),
    detectOomKilled(container),
    detectUnhealthy(container),
    detectNotRunning(container, policy),
  ];
  return [
    ...single.filter((entry): entry is ContainerFinding => entry !== null),
    ...detectDangerousMounts(container, policy),
  ];
}
