import { isIP } from 'node:net';

import type { ParsedAddress } from './ip-intel.types';

const MAPPED_IPV4_PREFIX = 0xffffn;

function ipv4Value(text: string): bigint {
  return text.split('.').reduce((value, octet) => (value << 8n) | BigInt(octet), 0n);
}

function ipv6Groups(text: string): string[] {
  return text === '' ? [] : text.split(':');
}

/** `text` has already passed `isIP`, so the shape is known to be valid. */
function ipv6Value(text: string): bigint {
  let hex = text;
  if (text.includes('.')) {
    const cut = text.lastIndexOf(':') + 1;
    const tail = ipv4Value(text.slice(cut));
    hex = `${text.slice(0, cut)}${(tail >> 16n).toString(16)}:${(tail & 0xffffn).toString(16)}`;
  }
  const [head = '', rest] = hex.split('::');
  const before = ipv6Groups(head);
  const after = ipv6Groups(rest ?? '');
  const zeros = Array.from({ length: 8 - before.length - after.length }, () => '0');
  return [...before, ...zeros, ...after].reduce(
    (value, group) => (value << 16n) | BigInt(`0x${group}`),
    0n,
  );
}

/** Strict: only what `node:net` calls an address, and no zone id (`fe80::1%eth0`). */
export function parseAddress(text: string): ParsedAddress | null {
  const family = text.includes('%') ? 0 : isIP(text);
  if (family === 4) return { family, value: ipv4Value(text) };
  if (family === 6) return { family, value: ipv6Value(text) };
  return null;
}

/** An IPv4-mapped IPv6 address (`::ffff:a.b.c.d`) is looked up as the IPv4 address it carries. */
export function toLookupAddress(address: ParsedAddress): ParsedAddress {
  return address.family === 6 && address.value >> 32n === MAPPED_IPV4_PREFIX
    ? { family: 4, value: address.value & 0xffff_ffffn }
    : address;
}

/** The compressed lower-case spelling. Call only with text `parseAddress` accepted. */
export function canonicalAddress(text: string): string {
  return isIP(text) === 6 ? new URL(`http://[${text}]`).hostname.slice(1, -1) : text;
}

/** One spelling per host: an IPv4-mapped IPv6 address becomes the plain IPv4 it carries. */
export function canonicalHostAddress(text: string): string {
  const parsed = parseAddress(text);
  if (parsed === null) return text;
  const effective = toLookupAddress(parsed);
  if (effective.family === parsed.family) return canonicalAddress(text);
  return [24n, 16n, 8n, 0n].map((shift) => String((effective.value >> shift) & 0xffn)).join('.');
}
