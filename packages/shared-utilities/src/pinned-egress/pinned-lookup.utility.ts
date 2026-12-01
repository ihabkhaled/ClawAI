import type { LookupFunction } from 'node:net';

import type { ApprovedAddress } from './pinned-egress.types';

/**
 * A socket `lookup` hook that answers every name with the approved addresses, so the connection
 * goes where the check looked. With `autoSelectFamily` (Node's default) the socket tries them in
 * turn. The URL keeps its name: `Host`, TLS SNI and the certificate check use the real host.
 *
 * Node calls no lookup for an IP literal: judge a literal before connecting (every function of
 * this module does, because `resolveApprovedAddresses` judges literals too).
 */
export function createPinnedLookup(addresses: readonly ApprovedAddress[]): LookupFunction {
  return (_hostname, options, callback): void => {
    const first = addresses[0];
    if (first === undefined) {
      callback(new Error('no approved address'), '', 4);
      return;
    }
    if (options.all === true) {
      callback(
        null,
        addresses.map((entry) => ({ address: entry.address, family: entry.family })),
      );
      return;
    }
    callback(null, first.address, first.family);
  };
}
