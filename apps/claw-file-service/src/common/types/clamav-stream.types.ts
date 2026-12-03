/** How one INSTREAM exchange of a body that is still arriving is bounded. */
export type InstreamStreamOptions = {
  /** Ends the exchange; its `reason` is the error the caller sees. */
  signal: AbortSignal;
  /** The exact number of bytes the body declared: more or fewer is the caller's error. */
  expectedBytes: number;
  /** Connect timeout, then the longest gap with no byte moving while the body is still being sent. */
  connectMs: number;
  idleMs: number;
  frameBytes: number;
};

/** Options of the read of a body's first bytes. */
export type StreamHeadOptions = {
  idleMs: number;
  signal: AbortSignal;
};

/** The start of a body, and the whole body (that start included) as one iterable. */
export type StreamHead = {
  head: Buffer;
  chunks: AsyncIterable<Buffer>;
};

/** What `ClamavClient.scanStream` needs about the body. */
export type ClamStreamScanOptions = {
  signal: AbortSignal;
  expectedBytes: number;
};
