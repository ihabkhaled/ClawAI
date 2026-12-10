import type { Socket } from 'node:net';

import type { EgressRefusal } from '../enums/egress-refusal.enum';

export interface EgressTarget {
  /** Normalized by the URL parser (so `0x7f.1` reads as `127.0.0.1`), without brackets. */
  host: string;
  port: number;
}

export interface EgressProxyOptions {
  /** Every A and AAAA answer for a name. */
  resolve: (host: string) => Promise<string[]>;
  /** True only for an address the child tools may connect to. */
  isAllowed: (address: string) => boolean;
  allowedPorts: ReadonlySet<number>;
  /** Bytes that may come back through this proxy; null = no cap. */
  maxDownstreamBytes: bigint | null;
  connectTimeoutMs: number;
  idleTimeoutMs: number;
  maxConnections: number;
  /** Called once, when the byte cap is passed. Every connection is already closed. */
  onOverflow?: () => void;
  /**
   * The egress proxy every connection must go through (the highlight worker, which has no route to
   * the internet and cannot resolve a public name). Then THAT proxy resolves and judges names; this
   * one still judges ports and IP literals, counts bytes and applies the cap. There is no direct
   * fallback.
   */
  upstream?: EgressTarget;
  /** Where to listen. Absent: an ephemeral loopback port that never keeps the process alive. */
  listen?: EgressTarget;
  /**
   * Plain HTTP to an IP literal keeps the client's `Host` header. A sidecar that checks a name
   * itself then asks for the address, and the site still needs its name to answer.
   */
  keepClientHostForAddress?: boolean;
}

/** A running DNS relay. */
export interface DnsForwarder {
  readonly port: number;
  close(): Promise<void>;
}

/** One connection through the upstream proxy: its socket, or the status that refused it. */
export interface EgressTunnel {
  socket: Socket | null;
  /** The upstream's answer; null when it did not answer at all. */
  status: number | null;
}

/** What one dial produced: a connected socket, or why there is none. */
export interface EgressDial {
  socket: Socket | null;
  refusal: EgressRefusal | null;
}

/** Counters of one proxy. They hold no host, path or header: a link can carry a secret. */
export interface EgressProxyStats {
  bytesDown: bigint;
  bytesUp: bigint;
  /** Refused destinations by reason. */
  refused: Readonly<Record<EgressRefusal, number>>;
  overflowed: boolean;
}

/** A running proxy: give `url` to the tool, `close` when the run ends. */
export interface EgressProxySession {
  readonly url: string;
  stats(): EgressProxyStats;
  close(): Promise<void>;
}

/** What one Highlight run asks of its own proxy. */
export interface EgressRunOptions {
  maxDownstreamBytes: bigint | null;
  onOverflow?: () => void;
}

/** The checked addresses of a destination and its port. */
export interface EgressDestination {
  addresses: readonly string[];
  port: number;
}

export type EgressDecision =
  { destination: EgressDestination; refusal: null } | { destination: null; refusal: EgressRefusal };

/** The subnet of one local network interface (`os.networkInterfaces()`'s `cidr`). */
export interface EgressLocalNetwork {
  address: string;
  prefix: number;
  family: 'ipv4' | 'ipv6';
}
