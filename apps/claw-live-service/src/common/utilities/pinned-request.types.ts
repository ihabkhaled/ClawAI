import type { Duplex } from 'node:stream';

export interface PinnedGetOptions {
  timeoutMs: number;
  maxBytes: number;
  /** Extra request headers (a platform API's client id, a JSON content type). */
  headers?: Readonly<Record<string, string>>;
  /** 'GET' by default; a POST sends `body`. */
  method?: 'GET' | 'POST';
  body?: string;
  /**
   * An already connected TLS stream to the URL's host (a tunnel through the egress proxy). Then no
   * address is looked up or dialed here.
   */
  connection?: Duplex;
}

export interface PinnedGetResult {
  status: number;
  /** Lower-case media type without parameters ('' when absent). */
  contentType: string;
  body: Buffer;
}
