import { chromium } from 'patchright';

import {
  HEADLESS_BROWSER_CONTROL_PORT,
  HEADLESS_BROWSER_PORT,
  HEADLESS_BROWSER_WS_PATH,
} from './common/constants/headless-fetch.constants';
import { createHeadlessBrowserControlServer } from './common/utilities/headless-browser-control.utility';
import { HeadlessBrowserSupervisor } from './common/utilities/headless-browser-supervisor.utility';
import {
  buildHeadlessLaunchOptions,
  parseHeadlessEgressProxy,
} from './common/utilities/headless-browser-launch.utility';
import { readProcessTreeRssMb } from './common/utilities/process-tree-rss.utility';

/**
 * Entry point of the `research-browser` container (TD-047): the headless Chromium of research-service's
 * rendering tier, away from research-service's secrets and network. The container is on an
 * internal network that holds only research-service and the `scraper-egress` proxy, so code running
 * inside Chromium (a fetch, a WebSocket, WebRTC, a socket opened by an exploit) has no route to an
 * internal address, the host or cloud metadata, whatever the page does. It reads no configuration
 * but the proxy's address, holds no secret and loads no application code.
 *
 * Chromium here is restarted on request (see `HeadlessBrowserSupervisor`): research-service owns the
 * numbers (registry settings `research.headless.*`) and asks over the control port, so memory a long run
 * of pages leaves behind is returned instead of growing to the container's cap.
 */
async function bootstrap(): Promise<void> {
  const proxyUrl = parseHeadlessEgressProxy(process.env.HEADLESS_EGRESS_PROXY);
  const supervisor = new HeadlessBrowserSupervisor(
    () =>
      chromium.launchServer({
        ...buildHeadlessLaunchOptions(proxyUrl),
        host: '0.0.0.0',
        port: HEADLESS_BROWSER_PORT,
        wsPath: HEADLESS_BROWSER_WS_PATH,
      }),
    async (pid) => readProcessTreeRssMb(pid),
    (message) => process.stdout.write(`${message}\n`),
    (error) => {
      process.stderr.write(`research-browser: cannot run Chromium: ${String(error)}\n`);
      process.exit(1);
    },
  );
  await supervisor.start();
  const control = createHeadlessBrowserControlServer(supervisor);
  await new Promise<void>((resolve) => {
    control.listen(HEADLESS_BROWSER_CONTROL_PORT, '0.0.0.0', resolve);
  });
  process.stdout.write('research-browser: Chromium is listening behind the egress proxy\n');
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      control.close();
      void supervisor.close().then(() => process.exit(0));
    });
  }
}

bootstrap().catch((error: unknown) => {
  process.stderr.write(`research-browser: failed to start: ${String(error)}\n`);
  process.exit(1);
});
