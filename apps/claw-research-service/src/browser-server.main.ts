import { chromium } from 'patchright';

import {
  HEADLESS_BROWSER_PORT,
  HEADLESS_BROWSER_WS_PATH,
} from './common/constants/headless-fetch.constants';
import {
  buildHeadlessLaunchOptions,
  parseHeadlessEgressProxy,
} from './common/utilities/headless-browser-launch.utility';

/**
 * Entry point of the `research-browser` container (TD-047): the headless Chromium of research-service's
 * rendering tier, away from research-service's secrets and network. The container is on an
 * internal network that holds only research-service and the `scraper-egress` proxy, so code running
 * inside Chromium (a fetch, a WebSocket, WebRTC, a socket opened by an exploit) has no route to an
 * internal address, the host or cloud metadata, whatever the page does. It reads no configuration
 * but the proxy's address, holds no secret and loads no application code.
 */
async function bootstrap(): Promise<void> {
  const proxyUrl = parseHeadlessEgressProxy(process.env.HEADLESS_EGRESS_PROXY);
  const server = await chromium.launchServer({
    ...buildHeadlessLaunchOptions(proxyUrl),
    host: '0.0.0.0',
    port: HEADLESS_BROWSER_PORT,
    wsPath: HEADLESS_BROWSER_WS_PATH,
  });
  process.stdout.write('research-browser: Chromium is listening behind the egress proxy\n');
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      void server.close().then(() => process.exit(0));
    });
  }
}

bootstrap().catch((error: unknown) => {
  process.stderr.write(`research-browser: failed to start: ${String(error)}\n`);
  process.exit(1);
});
