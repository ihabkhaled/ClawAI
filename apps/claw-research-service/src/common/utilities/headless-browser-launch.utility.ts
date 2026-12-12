import {
  HEADLESS_HOST_RESOLVER_NO_ANSWER,
  HEADLESS_LAUNCH_ARGS,
  HEADLESS_PROXY_BYPASS,
} from '../constants/headless-fetch.constants';
import type { HeadlessLaunchOptions } from '../types/headless-browser.types';

/** The proxy URL is the container's one setting: it must be an http URL naming the egress proxy. */
export function parseHeadlessEgressProxy(value: string | undefined): URL {
  if (value === undefined || value === '') {
    throw new Error('HEADLESS_EGRESS_PROXY_IS_REQUIRED');
  }
  const parsed = new URL(value);
  if (parsed.protocol !== 'http:' || parsed.hostname === '') {
    throw new Error('HEADLESS_EGRESS_PROXY_MUST_BE_HTTP');
  }
  return parsed;
}

/**
 * How the browser container starts Chromium (TD-047). Three layers, none of which trusts the page:
 * every request goes to the egress proxy (loopback included, no bypass list); the browser answers
 * no DNS question itself (the proxy's own name excepted); WebRTC may send no UDP past the proxy.
 * The container's network is the layer under these: it has no route but the proxy.
 */
export function buildHeadlessLaunchOptions(proxyUrl: URL): HeadlessLaunchOptions {
  const host = proxyUrl.hostname.replaceAll(/^\[|\]$/gu, '');
  return {
    headless: true,
    proxy: { server: proxyUrl.origin, bypass: HEADLESS_PROXY_BYPASS },
    args: [
      ...HEADLESS_LAUNCH_ARGS,
      `--host-resolver-rules=${HEADLESS_HOST_RESOLVER_NO_ANSWER}, EXCLUDE ${host}`,
    ],
  };
}
