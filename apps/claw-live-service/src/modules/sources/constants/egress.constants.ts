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
