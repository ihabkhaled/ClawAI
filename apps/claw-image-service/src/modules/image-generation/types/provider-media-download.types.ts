import type { PinnedFetchOptions } from '@claw/shared-utilities';

export type ProviderMediaDownloadOptions = {
  /** What `assertSafeRequestUrl` may allow for this link (see each caller). */
  allowedHosts: ReadonlySet<string>;
  /** True only when the link is on the host of the connector's OWN base URL. */
  allowPrivate: boolean;
  timeoutMs: number;
  headers?: Record<string, string>;
  maxBytes?: number;
};

export type ProviderMediaResolution = {
  /** Every address of a host. `undefined` in production: the shared resolver does it. */
  resolve: PinnedFetchOptions['resolve'];
};
