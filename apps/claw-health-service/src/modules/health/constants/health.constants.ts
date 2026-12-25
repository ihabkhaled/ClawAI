import { type DependencyProbe, type OptionalService } from '../types/health.types';

export const SERVICE_URLS: Record<string, string> = {
  'auth-service': 'https://auth-service:4001/api/v1/health',
  'chat-service': 'https://chat-service:4002/api/v1/health',
  'connector-service': 'https://connector-service:4003/api/v1/health',
  'routing-service': 'https://routing-service:4004/api/v1/health',
  'memory-service': 'https://memory-service:4005/api/v1/health',
  'file-service': 'https://file-service:4006/api/v1/health',
  'audit-service': 'https://audit-service:4007/api/v1/health',
  'ollama-service': 'https://ollama-service:4008/api/v1/health',
  'client-logs-service': 'https://client-logs-service:4010/api/v1/health',
  'server-logs-service': 'https://server-logs-service:4011/api/v1/health',
  'image-service': 'https://image-service:4012/api/v1/health',
  'file-generation-service': 'https://file-generation-service:4013/api/v1/health',
  'workspace-service': 'https://workspace-service:4014/api/v1/health',
  'agent-service': 'https://agent-service:4015/api/v1/health',
  'research-service': 'https://research-service:4016/api/v1/health',
  'llamacpp-service': 'https://llamacpp-service:4017/api/v1/health',
  'payment-service': 'https://payment-service:4018/api/v1/health',
  'threads-service': 'https://threads-service:4019/api/v1/health',
  'thread-generation-service': 'https://thread-generation-service:4020/api/v1/health',
  'plugin-service': 'https://plugin-service:4021/api/v1/health',
  'live-service': 'https://live-service:4022/api/v1/health',
  // OPTIONAL_SERVICES: probed only when CLAW_INCIDENT_SERVICE=true.
  'incident-service': 'https://incident-service:4024/api/v1/health',
  // Plain http: the watchdog has no TLS and no shared packages (ADR-274). `/api/v1/health` is 200 while it serves.
  'security-watchdog': 'http://security-watchdog:4100/api/v1/health',
};

/**
 * Services a host may leave out on purpose, each with the variable that turns it on. Switched off, the service is not
 * probed and is listed as a disabled dependency, so a host that never ran it is not reported degraded.
 */
export const OPTIONAL_SERVICES: readonly OptionalService[] = [
  { name: 'incident-service', variable: 'CLAW_INCIDENT_SERVICE' },
];

/** The values that turn an optional service on: the same three scripts/deploy-prod.sh and scripts/claw.sh accept. */
export const OPTIONAL_SERVICE_ON_VALUES: readonly string[] = ['true', '1', 'yes'];

export const HEALTH_CHECK_TIMEOUT_MS = 5000;

/**
 * Dependencies a service checks itself and reports in its own `/health` body,
 * surfaced here as if they were services of their own: they get a
 * `claw_service_up{service=…}` series (ADR-113), uptime history and a status
 * component, without health-service ever connecting to them.
 *
 * `clamav`: file-service PINGs clamd and answers `services.clamav` =
 * `up`/`down`/`disabled`. A missing key, `disabled`, or file-service itself
 * down means "not measured" — the row is omitted, never reported DOWN.
 *
 * `highlightClamav` / `highlightClamavSignatures`: the Highlight upload scanner sits on a network only the
 * highlight worker reaches, so nothing here (or in live-service) connects to it. The worker writes what clamd says to
 * a database row and live-service answers it from there (ADR-259 amendment). Signatures older than two days are
 * `down` while the scanner is `up`, which reads Degraded.
 *
 * `crawl4ai` / `flaresolverr` / `firecrawl`: research-service reads each
 * scraping sidecar's `fetch_strategy_configs` row and, when it is enabled,
 * GETs its cheap health route (ADR-121 addendum). Same `up`/`down`/`disabled`
 * contract; a down sidecar makes research `degraded`, never down.
 *
 * `deepWorker`: the deep research job worker container (no port). It beats a short-lived Redis key; research-service
 * answers `up`/`down`, and leaves the key out when Redis does not answer. Down degrades Research, never takes it down.
 *
 * `convertWorker`: the file conversion worker sits on a network only file-service reaches (no other service may send it
 * a job), so file-service reads its health and answers `up`/`down`. Down stops conversions, never uploads or chat.
 *
 * `videoDownloader` / `highlightWorker`: live-service reports them. The downloader sits on a network only live-service
 * shares; the highlight worker listens on nothing, so live-service reads the row it rewrites every minute.
 *
 * `researchBrowser`: the headless browser sits on research-service's own link, so research-service reports it.
 *
 * A dependency reported `disabled` gets no row and no series (it is not an
 * outage), but is listed in `AggregatedHealth.disabledDependencies` so the
 * status page shows it as DISABLED instead of "unknown".
 */
export const DEPENDENCY_PROBES: readonly DependencyProbe[] = [
  { name: 'clamav', source: 'file-service', key: 'clamav' },
  { name: 'highlight-clamav', source: 'live-service', key: 'highlightClamav' },
  { name: 'highlight-clamav-signatures', source: 'live-service', key: 'highlightClamavSignatures' },
  { name: 'crawl4ai', source: 'research-service', key: 'crawl4ai' },
  { name: 'flaresolverr', source: 'research-service', key: 'flaresolverr' },
  { name: 'firecrawl', source: 'research-service', key: 'firecrawl' },
  // The deep research job worker has no port: research-service reports it from a beat the worker leaves in Redis.
  { name: 'research-worker', source: 'research-service', key: 'deepWorker' },
  // On a network only file-service is on, so file-service reports it.
  { name: 'convert-worker', source: 'file-service', key: 'convertWorker' },
  { name: 'highlight-worker', source: 'live-service', key: 'highlightWorker' },
  { name: 'video-downloader', source: 'live-service', key: 'videoDownloader' },
  { name: 'research-browser', source: 'research-service', key: 'researchBrowser' },
];

/** What a source service reports for a dependency it has switched off on purpose. */
export const DEPENDENCY_DISABLED_STATUS = 'disabled';

/** The `error` a derived dependency carries when its source reports it down. Host-free. */
export const DEPENDENCY_DOWN_ERROR = 'dependency not answering (reported by its service)';

/** The Authorization scheme the detailed health view accepts. */
export const BEARER_SCHEME = 'Bearer';
