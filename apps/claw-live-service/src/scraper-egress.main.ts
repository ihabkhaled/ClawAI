import { getServers } from 'node:dns';

import { Logger } from '@nestjs/common';

import {
  EGRESS_DNS_PORT,
  EGRESS_GATE_LISTEN_HOST,
  EGRESS_GATE_REPORT_MS,
} from './modules/sources/constants/egress.constants';
import { EgressRefusal } from './modules/sources/enums/egress-refusal.enum';
import { startDnsForwarder } from './modules/sources/utilities/dns-forwarder.utility';
import { startEgressGate } from './modules/sources/utilities/egress-gate.utility';

/**
 * Entry point of the `scraper-egress` container (TD-047): the only way from the web scraping
 * sidecars (Crawl4AI, FlareSolverr, Firecrawl) to the internet, plus the DNS relay they need on
 * their internal network. It reads no configuration and no secret, and logs counts only.
 */
async function bootstrap(): Promise<void> {
  const logger = new Logger('ScraperEgress');
  const [resolver] = getServers();
  if (resolver === undefined) throw new Error('SCRAPER_EGRESS_HAS_NO_RESOLVER');
  const gate = await startEgressGate(undefined, true);
  const dns = await startDnsForwarder(
    { host: EGRESS_GATE_LISTEN_HOST, port: EGRESS_DNS_PORT },
    { host: resolver, port: EGRESS_DNS_PORT },
  );
  let reported = 0;
  setInterval(() => {
    const refused = gate.stats().refused[EgressRefusal.INTERNAL];
    if (refused <= reported) return;
    logger.warn(`refused ${String(refused - reported)} internal destination(s)`);
    reported = refused;
  }, EGRESS_GATE_REPORT_MS);
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      void Promise.all([gate.close(), dns.close()]).then(() => process.exit(0));
    });
  }
  logger.log('the scraper egress proxy and DNS relay are listening');
}

void bootstrap();
