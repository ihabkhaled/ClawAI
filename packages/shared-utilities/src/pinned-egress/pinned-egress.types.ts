/** Every address a name has. Production uses the operating system; tests inject a table. */
export type AddressResolver = (hostname: string) => Promise<readonly string[]>;

export type ApprovedAddress = {
  address: string;
  family: 4 | 6;
};

export type AddressPolicyOptions = {
  /**
   * True only for a destination somebody who may do so made private on purpose (a connector's
   * base URL, an operator's domain allow-list). It never admits a cloud-metadata address.
   */
  allowPrivate: boolean;
  resolve?: AddressResolver;
  dnsTimeoutMs?: number;
};

export type PinnedFetchOptions = {
  /** Asked again for every redirect hop. Absent = nothing private, ever. */
  allowPrivate?: boolean | ((url: URL) => boolean);
  resolve?: AddressResolver;
  dnsTimeoutMs?: number;
  /** Followed hops, only with `redirect: 'follow'`. */
  maxRedirects?: number;
  httpsOnly?: boolean;
  /** Longest silence on the socket before giving up. Absent = `fetch`'s own five minutes. */
  idleTimeoutMs?: number;
};

/** What a caller of `pinnedAxiosConfig` may change. Production passes nothing. */
export type PinnedAxiosOptions = {
  resolve?: AddressResolver;
  dnsTimeoutMs?: number;
};

/** One request of a pinned fetch, already normalised from a `RequestInit`. */
export type PinnedExchange = {
  method: string;
  headers: Headers;
  body: Buffer | null;
  signal?: AbortSignal;
  idleTimeoutMs?: number;
};

export type PinnedEgressProxyOptions = {
  /** Asked per destination host name. Absent = nothing private, ever. */
  allowPrivate?: (hostname: string) => boolean;
  resolve?: AddressResolver;
  dnsTimeoutMs?: number;
  connectTimeoutMs?: number;
};

export type PinnedEgressProxy = {
  /** `http://127.0.0.1:<port>`, for a client's proxy setting. */
  url: string;
  close(): Promise<void>;
};

export type ProxyDestination = {
  hostname: string;
  port: number;
};
