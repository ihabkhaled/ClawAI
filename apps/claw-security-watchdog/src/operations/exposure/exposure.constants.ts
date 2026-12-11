/**
 * What the outside-in look checks (ADR-284). Every list is fixed in code: nothing a user or an API call
 * sends can add a port, a path or a host.
 */
export interface ExposurePort {
  port: number;
  service: string;
  /** Meant to be reachable from the internet: open is normal. */
  expected: boolean;
  /** A database, queue or control socket: reachable from outside is a confirmed threat. */
  critical: boolean;
}

const expected = (port: number, service: string): ExposurePort => ({
  port,
  service,
  expected: true,
  critical: false,
});
const critical = (port: number, service: string): ExposurePort => ({
  port,
  service,
  expected: false,
  critical: true,
});
const internal = (port: number, service: string): ExposurePort => ({
  port,
  service,
  expected: false,
  critical: false,
});

export const EXPOSURE_PORTS: readonly ExposurePort[] = [
  expected(22, 'SSH'),
  expected(80, 'HTTP'),
  expected(443, 'HTTPS'),
  critical(2375, 'Docker API'),
  internal(3000, 'Web app'),
  internal(4001, 'Auth service'),
  critical(5432, 'PostgreSQL'),
  critical(5672, 'RabbitMQ'),
  critical(6379, 'Redis'),
  internal(8080, 'Alternate HTTP'),
  internal(9090, 'Prometheus'),
  critical(11434, 'Ollama'),
  critical(15672, 'RabbitMQ management'),
  critical(27017, 'MongoDB'),
];

/** A file that must never be served. `looksReal` tells it apart from an ordinary page answering 200. */
export interface ExposureFile {
  path: string;
  looksReal: RegExp;
}

export const EXPOSURE_FILES: readonly ExposureFile[] = [
  { path: '/.env', looksReal: /^[A-Z][A-Z0-9_]{2,60}=/m },
  { path: '/.git/config', looksReal: /^\[core\]/m },
  { path: '/.git/HEAD', looksReal: /^ref: refs\// },
  { path: '/docker-compose.yml', looksReal: /^services:/m },
  { path: '/backup.sql', looksReal: /CREATE TABLE|INSERT INTO|database dump|MySQL dump/i },
  { path: '/.aws/credentials', looksReal: /aws_access_key_id/i },
];

/** Response headers the front page must carry. */
export const EXPOSURE_HEADERS = [
  'strict-transport-security',
  'content-security-policy',
  'x-content-type-options',
  'x-frame-options',
  'referrer-policy',
] as const;

export const EXPOSURE_CATEGORIES = ['ports', 'tls', 'headers', 'files'] as const;

export const EXPOSURE_CHECK_INTERVAL_MS = 6 * 3_600_000;
/** The stack is still starting right after a deployment. */
export const EXPOSURE_FIRST_CHECK_DELAY_MS = 2 * 60_000;

export const EXPOSURE_PORT_TIMEOUT_MS = 3_000;
export const EXPOSURE_REQUEST_TIMEOUT_MS = 10_000;
export const EXPOSURE_BODY_LIMIT_BYTES = 4_096;
export const EXPOSURE_MAX_REDIRECTS = 3;

export const EXPOSURE_DOMAIN = 'network';
export const EXPOSURE_COLLECTION = 'watchdog_exposure_state';
