// The egress guard of the download tools (yt-dlp and the ffmpeg it starts): an in-process forward
// proxy on loopback that is the only route they are given. See egress-proxy.adapter.ts.

/** The proxy listens on loopback only: no other container can reach it. */
export const EGRESS_PROXY_HOST = '127.0.0.1';

/** Highlight downloads and probes: the web ports only. */
export const EGRESS_WEB_PORTS: ReadonlySet<number> = new Set([80, 443]);
/** Live: the same, plus the alternative HTTPS port its HLS reader already allows. */
export const EGRESS_LIVE_PORTS: ReadonlySet<number> = new Set([80, 443, 8443]);

export const EGRESS_CONNECT_TIMEOUT_MS = 15_000;
/** A tunnel or a forwarded request with no byte in either direction for this long is closed. */
export const EGRESS_IDLE_TIMEOUT_MS = 5 * 60_000;
export const EGRESS_MAX_CONNECTIONS = 128;
/** At most this many addresses of one name are tried, in order. */
export const EGRESS_MAX_ADDRESSES_TRIED = 4;
export const EGRESS_MAX_TARGET_CHARS = 16_384;
export const EGRESS_MAX_AUTHORITY_CHARS = 262;

/**
 * `host:port` of a CONNECT line. Every repeat is bounded and the two branches start with different
 * characters, so matching is linear.
 */
export const EGRESS_AUTHORITY_PATTERN =
  /^(\[[0-9A-Fa-f:.]{2,64}\]|[A-Za-z0-9._-]{1,253}):(\d{1,5})$/u;

/** Headers that belong to one hop and are never forwarded. */
export const EGRESS_HOP_BY_HOP_HEADERS: ReadonlySet<string> = new Set([
  'connection',
  'proxy-connection',
  'proxy-authorization',
  'proxy-authenticate',
  'keep-alive',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

/**
 * A child that sees one of these goes AROUND the proxy for the hosts it lists (proven with yt-dlp's
 * ffmpeg downloader on HLS segments, 2026-11-29). The child environment allow-list does not carry
 * them; if one ever reaches a child again, no tool runs.
 */
export const EGRESS_BYPASS_VARIABLES: readonly string[] = ['NO_PROXY', 'no_proxy'];

export const EGRESS_CONNECT_ESTABLISHED = 'HTTP/1.1 200 Connection Established\r\n\r\n';

/**
 * DI token of the upstream egress proxy (an `EgressTarget`). Only the highlight worker's module
 * provides it: its container has no route out, so every download tool and every direct request goes
 * through the `highlight-egress` container (ADR-237). Absent everywhere else.
 */
export const EGRESS_UPSTREAM = Symbol('EGRESS_UPSTREAM');

// The `highlight-egress` container: the same proxy, listening for the worker. Its networks hold the
// worker and nothing else (tools/__tests__/highlight-worker-network.test.mjs). The compose file's
// worker URL and healthcheck name this port.
export const EGRESS_GATE_LISTEN_HOST = '0.0.0.0';
export const EGRESS_GATE_PORT = 3128;
/** Several runs of one worker at once, each behind its own loopback proxy. */
export const EGRESS_GATE_MAX_CONNECTIONS = 256;
/** How often the count of refused internal destinations is logged, when it grew. */
export const EGRESS_GATE_REPORT_MS = 60_000;

// The `scraper-egress` container (TD-047) also relays DNS: its sidecars sit on an internal network,
// where Docker's resolver answers no public name.
export const EGRESS_DNS_PORT = 53;
export const EGRESS_DNS_TIMEOUT_MS = 5000;
/** Questions (UDP) and connections (TCP) open at once; more are dropped and the client asks again. */
export const EGRESS_DNS_MAX_IN_FLIGHT = 256;
