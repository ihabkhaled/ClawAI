/**
 * `HeadlessFetchAdapter`'s own bounds — separate from `fetch.constants.ts`
 * because a rendered page runs on a genuinely different cost/timing profile
 * than a plain HTTP GET: it boots a browser, executes the page's own
 * JavaScript, and only then has a DOM worth reading.
 */

/** Wall-clock budget for one page to finish navigating (the `load` event). */
export const HEADLESS_RENDER_NAVIGATION_TIMEOUT_MS = 15_000;

/**
 * After `load`, how long to wait for the network to go idle so late XHR
 * content lands. Bounded: a page holding a socket open never goes idle.
 */
export const HEADLESS_IDLE_WAIT_MS = 5_000;

/**
 * Resource types aborted for every headless request, including the initial
 * navigation's own subresources. Two independent reasons, not one:
 * scraping needs the DOM's text, never a rendered pixel, so these buy
 * nothing; and each one is a subrequest this adapter would otherwise have
 * to run through the anti-SSRF check for no benefit.
 */
export const HEADLESS_BLOCKED_RESOURCE_TYPES: ReadonlySet<string> = new Set([
  'image',
  'media',
  'font',
  'stylesheet',
]);

/**
 * Chromium keeps loopback traffic off its proxy by default. This removes that exception, so
 * `http://127.0.0.1/` from a page goes to the egress proxy and is refused there (TD-047).
 */
export const HEADLESS_PROXY_BYPASS = '<-loopback>';

/** WebRTC opens UDP past the proxy unless it is told not to. */
export const HEADLESS_LAUNCH_ARGS: readonly string[] = [
  '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
  '--webrtc-ip-handling-policy=disable_non_proxied_udp',
  '--disable-background-networking',
];

/**
 * Chromium never asks a resolver itself: every name that is not the proxy's own is unresolvable
 * inside the browser, so a page cannot learn or rebind an address. The proxy resolves each name
 * once and dials the address it checked.
 */
export const HEADLESS_HOST_RESOLVER_NO_ANSWER = 'MAP * ~NOTFOUND';

/**
 * Where the browser lives (TD-047): its own container, `research-browser`, on a network that holds only
 * it, research-service and the `scraper-egress` proxy. The address is a constant: a configuration
 * row or a request can never point the tier at another host.
 */
export const HEADLESS_BROWSER_PORT = 3300;
export const HEADLESS_BROWSER_WS_PATH = 'browser';
export const HEADLESS_BROWSER_ENDPOINT = `ws://research-browser:${String(HEADLESS_BROWSER_PORT)}/${HEADLESS_BROWSER_WS_PATH}`;
export const HEADLESS_BROWSER_CONNECT_TIMEOUT_MS = 10_000;

/** Hard cap on the rendered HTML's own byte length, mirroring FETCH_MAX_BYTES. */
export const HEADLESS_RENDER_MAX_BYTES = 4 * 1024 * 1024;

/**
 * The browser container's control endpoint (a leak fix, 2026-12-18): Chromium memory only comes back when the
 * browser restarts, and a Playwright client cannot restart a launched server (the server ignores its stop and
 * kill), so research-service asks the container to. Same fixed internal address as the browser itself, on the
 * network only research-service and the egress proxy share; a request or a settings row can never move it.
 */
// invariant(wire): fixed internal port of the control endpoint, next to the browser's own 3300
export const HEADLESS_BROWSER_CONTROL_PORT = 3301;
export const HEADLESS_BROWSER_CONTROL_ENDPOINT = `http://research-browser:${String(HEADLESS_BROWSER_CONTROL_PORT)}`;
/** A restart closes and starts Chromium (about a second); a control call that takes longer than this is treated as failed. */
// invariant(security): hard bound on a call to an internal endpoint so a wedged container cannot hold a fetch for ever
export const HEADLESS_BROWSER_CONTROL_TIMEOUT_MS = 30_000;
/** The control endpoint takes a few bytes of JSON; anything larger is refused unread. */
// invariant(security): request-body cap of the control endpoint
export const HEADLESS_BROWSER_CONTROL_MAX_BODY_BYTES = 1_024;
/** Linux `/proc/<pid>/stat` counts resident memory in pages of this size. */
// invariant(unit): the kernel page size /proc reports resident memory in
export const HEADLESS_PROC_PAGE_BYTES = 4_096;
export const HEADLESS_BYTES_PER_MB = 1_048_576;
