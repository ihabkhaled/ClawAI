import { resolveApprovedAddresses } from '@claw/shared-utilities';

import { outboundResolution, outboundTransport } from './src/common/constants/outbound.constants';

// Unit tests never touch real DNS: every pinned destination resolves to one documented
// public address unless a spec installs its own resolver (ADR-245).
outboundResolution.resolve = (): Promise<readonly string[]> => Promise.resolve(['93.184.216.34']);

// Unit tests never open a socket to it either: the pinned client keeps the REAL address
// judgement and then hands the request to the (mocked) global fetch.
// `http-pinned.utility.spec.ts` puts the real client back.
outboundTransport.pinned = async (url, init, options): Promise<Response> => {
  await resolveApprovedAddresses(url.hostname, {
    allowPrivate: options.allowPrivate === true,
    resolve: options.resolve,
  });
  return fetch(url, init);
};
