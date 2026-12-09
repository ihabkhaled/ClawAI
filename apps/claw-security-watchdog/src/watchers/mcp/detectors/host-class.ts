import { isIP } from 'node:net';

/**
 * What kind of place a host string points at. Pure string work, no DNS: the feed carries the host
 * as stored at registration, and the watchdog never dials it.
 */
export type McpHostClass =
  | 'metadata'
  | 'link-local'
  | 'loopback'
  | 'private'
  | 'raw-ip'
  | 'localhost-port'
  | 'shell-metacharacters'
  | 'public';

const SHELL_METACHARACTERS_RE = /[\s;|&$`<>(){}\\'"!*?#~]/;
const METADATA_HOST_RE = /^(metadata\.google\.internal|metadata\.azure\.com|100\.100\.100\.200)$/i;
const HOST_PORT_RE = /^(.+):(\d{1,5})$/;

function splitPort(host: string): { name: string; port: string | null } {
  if (host.startsWith('[')) {
    const end = host.indexOf(']');
    if (end < 0) return { name: host, port: null };
    const rest = host.slice(end + 1);
    return { name: host.slice(1, end), port: rest.startsWith(':') ? rest.slice(1) : null };
  }
  if (isIP(host) === 6) return { name: host, port: null };
  const match = HOST_PORT_RE.exec(host);
  return match === null
    ? { name: host, port: null }
    : { name: match[1] ?? host, port: match[2] ?? null };
}

function octets(address: string): number[] {
  return address.split('.').map((part) => Number.parseInt(part, 10));
}

function classifyV4(address: string): McpHostClass {
  const [a = 0, b = 0] = octets(address);
  if (a === 169 && b === 254) return 'link-local';
  if (a === 127 || a === 0) return 'loopback';
  if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) return 'private';
  if (a === 100 && b >= 64 && b <= 127) return 'private';
  return 'raw-ip';
}

function classifyV6(address: string): McpHostClass {
  const lower = address.toLowerCase();
  if (lower === '::1' || lower === '::') return 'loopback';
  if (lower.startsWith('fe80:')) return 'link-local';
  if (/^f[cd][0-9a-f]{2}:/.test(lower)) return 'private';
  const mapped = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(lower);
  if (mapped?.[1] !== undefined) return classifyV4(mapped[1]);
  return 'raw-ip';
}

/** Classifies a host (optionally `host:port`) most-dangerous-first. Never throws. */
export function classifyMcpHost(rawHost: string): McpHostClass {
  const trimmed = rawHost.trim();
  if (trimmed === '') return 'public';
  if (SHELL_METACHARACTERS_RE.test(trimmed)) return 'shell-metacharacters';
  const { name, port } = splitPort(trimmed.toLowerCase());
  if (METADATA_HOST_RE.test(name)) return 'metadata';
  const version = isIP(name);
  if (version === 4) return classifyV4(name);
  if (version === 6) return classifyV6(name);
  if (name === 'localhost' || name.endsWith('.localhost')) {
    return port === null ? 'loopback' : 'localhost-port';
  }
  if (name.endsWith('.internal') || name.endsWith('.local')) return 'private';
  return 'public';
}

/** Hosts that should never be a stored MCP server: the egress guard refuses them, so seeing one is a bypass signal. */
export function isInternalHostClass(hostClass: McpHostClass): boolean {
  return (
    hostClass === 'metadata' ||
    hostClass === 'link-local' ||
    hostClass === 'loopback' ||
    hostClass === 'localhost-port' ||
    hostClass === 'private'
  );
}
