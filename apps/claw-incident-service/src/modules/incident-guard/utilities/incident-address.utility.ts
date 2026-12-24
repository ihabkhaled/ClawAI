import { isIP } from 'node:net';

import {
  INCIDENT_UNKNOWN_ADDRESS,
  IPV6_GROUPS,
  IPV6_NETWORK_GROUPS,
} from '../constants/incident-guard.constants';

function groupsOf(part: string): string[] {
  return part === '' ? [] : part.split(':');
}

/**
 * What an address is counted under. IPv4 is itself. IPv6 is its /64: one customer owns a whole /64, so counting
 * single addresses would give them a fresh budget for every request.
 */
export function addressSubject(address: string): string {
  const version = isIP(address);
  if (version === 0) return INCIDENT_UNKNOWN_ADDRESS;
  if (version === 4) return address;
  const [plain = ''] = address.toLowerCase().split('%');
  const [head = '', tail = ''] = plain.split('::');
  const leading = groupsOf(head);
  const trailing = groupsOf(tail);
  const missing = Math.max(0, IPV6_GROUPS - leading.length - trailing.length);
  return [...leading, ...Array.from({ length: missing }, () => '0'), ...trailing]
    .slice(0, IPV6_NETWORK_GROUPS)
    .map((group) => group.replace(/^0+(?=.)/u, ''))
    .join(':');
}
