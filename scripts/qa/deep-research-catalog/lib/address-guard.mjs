// Refuses private, local and reserved addresses. Used on every host the probe touches: a literal IP, a name that
// resolves to one, and every redirect hop. Public pages only.
import dns from 'node:dns';
import net from 'node:net';

const BLOCKED_NAME_SUFFIXES = [
  '.local',
  '.localhost',
  '.internal',
  '.lan',
  '.home',
  '.corp',
  '.intranet',
];

function v4ToInt(text) {
  const parts = text.split('.').map(Number);
  return ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3];
}

const V4_RANGES = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
].map(([base, bits]) => ({ start: v4ToInt(base), size: 2 ** (32 - bits) }));

function isPrivateV4(ip) {
  const value = v4ToInt(ip);
  return V4_RANGES.some((range) => value >= range.start && value < range.start + range.size);
}

/** Expands an IPv6 text into eight 16-bit groups, or null when it is not valid. */
function expandV6(ip) {
  let text = ip.split('%')[0].toLowerCase();
  const lastColon = text.lastIndexOf(':');
  const tail = text.slice(lastColon + 1);
  if (tail.includes('.')) {
    if (!net.isIPv4(tail)) {
      return null;
    }
    const value = v4ToInt(tail);
    text = `${text.slice(0, lastColon + 1)}${(value >>> 16).toString(16)}:${(value & 0xffff).toString(16)}`;
  }
  const halves = text.split('::');
  if (halves.length > 2) {
    return null;
  }
  const head = halves[0] === '' ? [] : halves[0].split(':');
  const rest = halves.length === 2 && halves[1] !== '' ? halves[1].split(':') : [];
  const missing = 8 - head.length - rest.length;
  if ((halves.length === 1 && missing !== 0) || missing < 0) {
    return null;
  }
  const groups = [
    ...head,
    ...Array.from({ length: halves.length === 2 ? missing : 0 }, () => '0'),
    ...rest,
  ];
  return groups.length === 8 ? groups.map((group) => Number.parseInt(group, 16)) : null;
}

function isPrivateV6(ip) {
  const groups = expandV6(ip);
  if (groups === null || groups.some((group) => Number.isNaN(group))) {
    return true;
  }
  const embeddedV4 = (high, low) => `${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`;
  if (
    groups.slice(0, 5).every((group) => group === 0) &&
    (groups[5] === 0xffff || groups[5] === 0)
  ) {
    // ::, ::1, ::ffff:a.b.c.d and the deprecated ::a.b.c.d
    return groups[5] === 0 && groups[6] === 0 && groups[7] <= 1
      ? true
      : isPrivateV4(embeddedV4(groups[6], groups[7]));
  }
  if (groups[0] === 0x64 && groups[1] === 0xff9b) {
    return isPrivateV4(embeddedV4(groups[6], groups[7]));
  }
  if (groups[0] === 0x2002) {
    return isPrivateV4(embeddedV4(groups[1], groups[2]));
  }
  if (
    (groups[0] & 0xfe00) === 0xfc00 ||
    (groups[0] & 0xffc0) === 0xfe80 ||
    (groups[0] & 0xff00) === 0xff00
  ) {
    return true;
  }
  return groups[0] === 0x2001 && groups[1] === 0x0db8;
}

/** True when the address is private, loopback, link-local, multicast or otherwise not a public internet address. */
export function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) {
    return isPrivateV4(ip);
  }
  if (net.isIPv6(ip)) {
    return isPrivateV6(ip);
  }
  return true;
}

/** Throws a coded error when the host name or literal address cannot be a public site. */
export function assertPublicHostName(hostname) {
  const host = hostname.replace(/^\[|\]$/gu, '').toLowerCase();
  if (
    host === '' ||
    host === 'localhost' ||
    BLOCKED_NAME_SUFFIXES.some((suffix) => host.endsWith(suffix))
  ) {
    throw Object.assign(new Error(`refused: ${host || 'empty host'} is not a public host`), {
      code: 'EPRIVATE',
    });
  }
  if (net.isIP(host) !== 0 && isPrivateAddress(host)) {
    throw Object.assign(new Error(`refused: ${host} is a private address`), { code: 'EPRIVATE' });
  }
}

/** A `lookup` for http.request: resolves, then refuses when ANY answer is private (stops DNS rebinding to the inside). */
export function guardedLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) {
      callback(error);
      return;
    }
    const bad = addresses.find((entry) => isPrivateAddress(entry.address));
    if (bad !== undefined) {
      callback(
        Object.assign(new Error(`refused: ${hostname} resolves to a private address`), {
          code: 'EPRIVATE',
        }),
      );
      return;
    }
    if (options.all === true) {
      callback(null, addresses);
      return;
    }
    callback(null, addresses[0].address, addresses[0].family);
  });
}
