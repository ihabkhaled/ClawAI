/** Small, pure address/port helpers shared by the port scanner and outbound monitor. */

export interface AddressPort {
  address: string;
  port: number;
}

/** Parses an `ss`-style "address:port" column, including bracketed IPv6 (`[::1]:9000`). */
export function parseAddressPort(value: string): AddressPort | null {
  const lastColon = value.lastIndexOf(':');
  if (lastColon === -1) {
    return null;
  }
  const rawAddress = value.slice(0, lastColon) || '*';
  const portStr = value.slice(lastColon + 1);
  const port = Number.parseInt(portStr, 10);
  if (Number.isNaN(port)) {
    return null;
  }
  return { address: stripBrackets(rawAddress), port };
}

function stripBrackets(address: string): string {
  return address.startsWith('[') && address.endsWith(']') ? address.slice(1, -1) : address;
}

/** A socket bound only to loopback is never reachable from outside the host. */
export function isLoopbackAddress(address: string): boolean {
  return address === '::1' || address.startsWith('127.');
}

/**
 * A peer address inside the host's own private/container network (RFC 1918, loopback) —
 * not real internet egress. Anything else, including IPv6 ULA/link-local, is treated
 * conservatively as a real destination so an unexpected egress is never silently dropped.
 */
export function isPrivateNetworkAddress(address: string): boolean {
  if (address === '::1' || address === '::') {
    return true;
  }
  if (address.startsWith('127.')) {
    return true;
  }
  const octets = address.split('.').map((part) => Number.parseInt(part, 10));
  if (octets.length === 4 && octets.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
    const [a, b] = octets as [number, number, number, number];
    if (a === 10) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
  }
  return false;
}
