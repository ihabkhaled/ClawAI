import type { PinnedFetchOptions } from '@claw/shared-utilities';

export type OutboundResolution = {
  /** Every address of a host. `undefined` in production: the shared resolver does it. */
  resolve: ((host: string) => Promise<readonly string[]>) | undefined;
};

export type OutboundTransport = {
  pinned: (url: URL, init: RequestInit, options: PinnedFetchOptions) => Promise<Response>;
};
