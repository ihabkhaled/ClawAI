import { isIP } from 'node:net';

import { isCloudMetadataHost, isPublicIpAddress, unbracketHost } from '@claw/shared-utilities';

/**
 * Range checks on RESOLVED addresses (and on IP literals). The ranges and the byte-level IPv6
 * parsing live in `@claw/shared-utilities` (`network-address/`), shared with the other outbound
 * guards; this file keeps research-service's two questions.
 */

/** Whether any IP (v4 or v6, any spelling) is not a public unicast address. */
export function isNonPublicIp(address: string): boolean {
  return !isPublicIpAddress(address);
}

/** Whether an IP is a cloud-metadata endpoint, including wrapped in IPv6. */
export function isMetadataIp(address: string): boolean {
  return isIP(unbracketHost(address).split('%')[0] ?? '') !== 0 && isCloudMetadataHost(address);
}
